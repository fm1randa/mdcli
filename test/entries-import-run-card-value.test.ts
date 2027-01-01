import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHome, MANUAL_AUTH, mutations, offContract, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE } from './fixtures.js';
import { mockStatement, SINCE } from './import-harness.js';

// On a card the candidates are the whole invoice, so a plan may link an item of another value, and the
// server gives it the bank value whatever `sobrescrever` says (#553). Fictional ids: 202 is Cartão
// Teste (connection account 302).

const TX = 'aaaa1111-1111-4000-8000-000000000001';

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/integracao/connections', [
    { id: 501, status: 'UPDATED', accounts: [{ id: 302, type: 'CARTAOCREDITO', conta: 202 }] },
  ]);
  api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/lancamentos/duplicidade', {});
  api.on('POST /v1/integracao/transactions/markImported', {});
  api.on('POST /v1/lancamentos/conciliacao', {});
  api.on('POST /v1/lancamentos/importar', {});
  mockStatement(api, [{ integrationId: TX, descricao: 'Assinatura Ficticia', valor: -10.5, data: '2026-10-07', moeda: 1 }], { connectionAccount: 302 });
  api.on('GET /v1/cartoes/202/fatura/2026-01-16', {
    vencimento: '2026-01-16',
    fechamento: '2026-01-08',
    valor: -20.5,
    lancamentos: [
      { id: 801, descricao: 'Assinatura', valor: -10, data: '2026-10-07', dataCompetencia: '2026-10-07', status: 'nconciliado' },
      { id: 802, descricao: 'Mesmo valor', valor: -10.5, data: '2026-10-01', dataCompetencia: '2026-10-01', status: 'nconciliado' },
    ],
  });
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

function link(entry: number, args: string[]) {
  const path = join(home.dir, 'plan.json');
  writeFileSync(path, JSON.stringify({ transactions: [{ id: 'aaaa1111', action: 'conciliate', entry }] }));
  return runCli(['entries', 'import', 'run', '-a', '202', '--since', SINCE, '--plan', path, ...args], { home, api });
}

const WARNING = 'aaaa1111: the value of entry 801 changes from -R$\u00a010,00 to -R$\u00a010,50, the bank value.';

describe('entries import run: linking a card item of another value', () => {
  test.each(['--no-overwrite', '--overwrite'])('%s: --json shows the bank value after, and stderr warns', async (flag) => {
    const result = await link(801, ['--dry-run', '--json', flag]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).conciliated).toMatchObject([
      { entryId: 801, before: { value: -10, description: 'Assinatura' }, after: { value: -10.5, description: 'Assinatura' } },
    ]);
    expect(result.stderr).toContain(WARNING);
    expect(mutations(api)).toEqual([]);
  });

  test('the summary shows both values, and the request still carries the bank row', async () => {
    const result = await link(801, ['--yes', '--no-overwrite']);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/801.*-R\$\u00a010,00.*-R\$\u00a010,50/);
    expect(result.stderr).toContain(WARNING);
    const request = mutations(api).find(({ path }) => path === '/v1/lancamentos/conciliacao');
    expect(request?.body).toMatchObject({
      sobrescrever: false,
      lancamentos: [{ data: '2026-10-07', valor: -10.5, descricao: 'Assinatura Ficticia', ids: [801] }],
    });
  });

  test('a bank row without a value changes nothing, as the request sends none', async () => {
    api.on('GET /v1/integracao/account/302/transactions', offContract({
      inicio: '2026-10-01',
      fim: '2026-10-10',
      saldo: 0,
      lancamentos: [{ integrationId: TX, descricao: 'Assinatura Ficticia', data: '2026-10-07', moeda: 1 }],
    }));

    const result = await link(801, ['--dry-run', '--json', '--no-overwrite']);

    expect(JSON.parse(result.stdout).conciliated).toMatchObject([{ before: { value: -10 }, after: { value: -10 } }]);
    expect(result.stderr).toBe('');
  });

  test('an item of the same value gives no warning', async () => {
    const result = await link(802, ['--dry-run', '--json', '--no-overwrite']);

    expect(JSON.parse(result.stdout).conciliated).toMatchObject([{ before: { value: -10.5 }, after: { value: -10.5 } }]);
    expect(result.stderr).toBe('');
  });
});
