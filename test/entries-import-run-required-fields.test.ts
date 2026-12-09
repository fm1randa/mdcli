import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, SAVINGS_ACCOUNT, sessionWithUsage } from './fixtures.js';
import { FakeEditor } from './import-edit-harness.js';
import { CONNECTIONS, mockStatement, SINCE } from './import-harness.js';

// The fields the usage settings make required, on `entries import run` (#435). Fictional ids: 201 is
// Conta Teste (connection account 301), category 10 is Alimentação (d), 30 is Transferência (t), and 204
// is the other account of a transfer. The web marks a row invalid, and does not import it, when a
// setting requires a contact, center or project on an entry that is not a transfer, or a payment method
// outside a credit card (mdb.js 22106-22116). The import fills none of those fields.

const TX1 = 'aaaa1111-1111-4000-8000-000000000001';
const TX2 = 'bbbb2222-2222-4000-8000-000000000002';
const IMPORT_PATH = '/v1/lancamentos/importar';

let api: MockApi;
let home: TestHome;
let fake: FakeEditor;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/integracao/connections', CONNECTIONS);
  api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [...ACCOUNTS_RESPONSE.items, SAVINGS_ACCOUNT] });
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/lancamentos/duplicidade', {});
  api.on('GET /v2/lancamentos', { list: [], meta: { total: 0, page: 1, pageSize: 500 } });
  api.on('POST /v1/integracao/transactions/markImported', {});
  api.on('POST /v1/lancamentos/importar', {});
  api.on('POST /v1/lancamentos/conciliacao', {});
  mockStatement(api, [
    { integrationId: TX1, descricao: 'Padaria Ficticia', valor: -12.34, data: '2026-10-07', moeda: 1 },
    { integrationId: TX2, descricao: 'Resgate Ficticio', valor: 50, data: '2026-10-08', moeda: 1 },
  ]);
  home = createHome(MANUAL_AUTH);
  fake = new FakeEditor();
});

afterEach(() => {
  api.stop();
  home.cleanup();
  fake.cleanup();
});

function run(args: string[], env: Record<string, string> = {}) {
  return runCli(['entries', 'import', 'run', '-a', '201', '--since', SINCE, '--yes', ...args], { home, api, extraEnv: env });
}

function plan(transactions: unknown[]) {
  const path = join(home.dir, 'plan.json');
  writeFileSync(path, JSON.stringify({ transactions }));
  return run(['--plan', path]);
}

/** The integrationIds the import POST sent, in order. */
function imported(): string[] {
  const request = mutations(api).find((item) => item.path === IMPORT_PATH);
  const body = request?.body as { lancamentos: { integrationId: string }[] } | undefined;
  return body?.lancamentos.map((entry) => entry.integrationId) ?? [];
}

const EXPENSE = { id: 'aaaa1111', action: 'import', category: 10 };
const TRANSFER = { id: 'bbbb2222', action: 'import', category: 30, transferAccount: '204' };

describe('entries import run: fields the usage settings require', () => {
  test('--plan refuses an expense a setting requires a contact of, and writes nothing; with the setting off it imports', async () => {
    api.on('GET /v1/frontend/sessao', sessionWithUsage({ contatosO: true }));

    const refused = await plan([EXPENSE]);

    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain(
      'aaaa1111: The account\'s usage settings require fields the import does not fill (contatosO); '
      + 'the web does not import this entry either.',
    );
    expect(mutations(api)).toEqual([]);

    api.on('GET /v1/frontend/sessao', sessionWithUsage({ contatosO: false }));
    const accepted = await plan([EXPENSE]);

    expect(accepted.stderr).toBe('');
    expect(accepted.exitCode).toBe(0);
    expect(imported()).toEqual([TX1]);
  });

  test('a transfer needs no contact, center or project, but needs a payment method outside a card', async () => {
    api.on('GET /v1/frontend/sessao', sessionWithUsage({ contatosO: true, centrosO: true, projetosO: true, formasO: true }));

    const refused = await plan([TRANSFER]);

    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain('bbbb2222: The account\'s usage settings require fields the import does not fill (formasO);');
    expect(mutations(api)).toEqual([]);

    api.on('GET /v1/frontend/sessao', sessionWithUsage({ contatosO: true, centrosO: true, projetosO: true }));
    const accepted = await plan([TRANSFER]);

    expect(accepted.stderr).toBe('');
    expect(accepted.exitCode).toBe(0);
    expect(imported()).toEqual([TX2]);
  });

  test('--ids with --category lists every required field, and the document number is not one', async () => {
    api.on('GET /v1/frontend/sessao', sessionWithUsage({ ndocumentoO: true, centrosO: true, formasO: true, projetosO: true }));

    const refused = await run(['--ids', 'aaaa1111', '--category', '10']);

    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain(
      'aaaa1111: The account\'s usage settings require fields the import does not fill (centrosO, formasO, projetosO);',
    );
    expect(mutations(api)).toEqual([]);

    api.on('GET /v1/frontend/sessao', sessionWithUsage({ ndocumentoO: true }));
    const accepted = await run(['--ids', 'aaaa1111', '--category', '10']);

    expect(accepted.stderr).toBe('');
    expect(accepted.exitCode).toBe(0);
    expect(imported()).toEqual([TX1]);
  });

  test('--edit reopens the file with the refusal, and imports once the setting is off', async () => {
    api.on('GET /v1/frontend/sessao', sessionWithUsage({ projetosO: true }));
    const line = 'import aaaa1111 2026-10-07 -12.34 Alimentação | Padaria Ficticia\n';

    const result = await run(['--edit'], { EDITOR: fake.script([line, line]) });

    expect(result.exitCode).toBe(1);
    expect(fake.seen(2)).toContain(
      '# error: aaaa1111: The account\'s usage settings require fields the import does not fill (projetosO);',
    );
    expect(mutations(api)).toEqual([]);
  });
});
