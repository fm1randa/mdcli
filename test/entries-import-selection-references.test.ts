import { afterEach, beforeEach, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, SAVINGS_ACCOUNT, TAG_WORK } from './fixtures.js';
import { CONNECTIONS, mockStatement, SINCE } from './import-harness.js';

// #413: how `entries import run --plan` resolves the references of its items. `lazyRegistry`
// (src/lib/reference.ts) reads a registry on the first reference of a batch and keeps it, so a plan
// naming several tags or transfer accounts reads each registry once, however many distinct references
// it holds; and the problems come in a fixed order per item. Fictional ids: 201 Conta Teste, 204 Poupança Teste (transfer target),
// 30 Transferência (t), 501 Trabalho and 503 Viagem (active tags).

const TX1 = 'aaaa1111-1111-4000-8000-000000000001';
const TX2 = 'bbbb2222-2222-4000-8000-000000000002';
const TAG_TRIP = { id: 503, nome: 'Viagem', status: true, cor: '0000FF' };

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/integracao/connections', CONNECTIONS);
  api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [...ACCOUNTS_RESPONSE.items, SAVINGS_ACCOUNT] });
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('POST /v1/lancamentos/importar', {});
  api.on('POST /v1/integracao/transactions/markImported', {});
  api.on('GET /v1/cadastros/tags', [TAG_WORK, TAG_TRIP]);
  api.on('GET /v1/lancamentos/duplicidade', {});
  api.on('GET /v2/lancamentos', { list: [], meta: { total: 0, page: 1, pageSize: 500 } });
  mockStatement(api, [
    { integrationId: TX1, descricao: 'Ted Ficticia', valor: 15, data: '2026-10-07', moeda: 1 },
    { integrationId: TX2, descricao: 'Ted Ficticia', valor: 16, data: '2026-10-08', moeda: 1 },
  ]);
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

/** How many times a dry run of `transactions` reads `path`. */
async function readsOf(path: string, transactions: unknown[]): Promise<number> {
  api.requests.splice(0);
  const plan = join(home.dir, 'plan.json');
  writeFileSync(plan, JSON.stringify({ transactions }));
  const result = await runCli(['entries', 'import', 'run', '-a', '201', '--since', SINCE, '--plan', plan, '--dry-run'], { home, api });
  expect(result.stderr).toBe('');
  expect(result.exitCode).toBe(0);
  return api.requests.filter((request) => request.method === 'GET' && request.path === path).length;
}

test('a plan reads the tag registry once, however many distinct tags its items name', async () => {
  const one = await readsOf('/v1/cadastros/tags', [{ id: 'aaaa1111', action: 'import', category: 20, tags: ['Viagem'] }]);
  const several = await readsOf('/v1/cadastros/tags', [
    { id: 'aaaa1111', action: 'import', category: 20, tags: ['Viagem', 501] },
    { id: 'bbbb2222', action: 'import', category: 20, tags: ['trabalho', 503] },
  ]);

  expect(one).toBe(1);
  expect(several).toBe(one);
});

test('a plan reads the account registry the same number of times for one transfer account as for several', async () => {
  const one = await readsOf('/v1/cadastros/contas', [{ id: 'aaaa1111', action: 'import', category: 30, transferAccount: 204 }]);
  const several = await readsOf('/v1/cadastros/contas', [
    { id: 'aaaa1111', action: 'import', category: 30, transferAccount: 204 },
    { id: 'bbbb2222', action: 'import', category: 30, transferAccount: 'Poupança Teste' },
  ]);

  expect(several).toBe(one);
});

test('an item refused on every reference reports its category, then its transfer account, then its tag', async () => {
  const plan = join(home.dir, 'plan.json');
  writeFileSync(plan, JSON.stringify({
    transactions: [{ id: 'aaaa1111', action: 'import', category: 'Sumida', transferAccount: 'Sumida', tags: ['Sumida'] }],
  }));

  const result = await runCli(['entries', 'import', 'run', '-a', '201', '--since', SINCE, '--plan', plan, '--yes'], { home, api });

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain(
    [
      'aaaa1111: No category matches "Sumida". See: mdcli categories list',
      'aaaa1111: No account matches "Sumida". See: mdcli accounts list',
      'aaaa1111: No tag matches "Sumida". See: mdcli tags list',
    ].join('\n'),
  );
  expect(mutations(api)).toEqual([]);
});
