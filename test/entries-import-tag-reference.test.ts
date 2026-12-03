import { afterEach, beforeEach, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, TAG_PERSONAL, TAG_WORK } from './fixtures.js';
import { CONNECTIONS, mockStatement, SINCE } from './import-harness.js';

// #382: the import refuses an inactive tag however the plan names it, by ID or
// Alias as well as by name, through the same resolver as entries create --tags.
// Fictional ids: 501 Trabalho (active), 502 Pessoal (inactive, Alias "pes").
const TX = 'bbbb2222-2222-4000-8000-000000000002';

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/integracao/connections', CONNECTIONS);
  api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/cadastros/tags', [TAG_WORK, TAG_PERSONAL]);
  api.on('GET /v1/lancamentos/duplicidade', {});
  api.on('POST /v1/integracao/transactions/markImported', {});
  api.on('POST /v1/lancamentos/importar', {});
  mockStatement(api, [{ integrationId: TX, descricao: 'Farmacia Ficticia', valor: -30, data: '2026-10-08', moeda: 1 }]);
  api.on('GET /v2/lancamentos', { list: [], meta: { total: 0, page: 1, pageSize: 500 } });
  home = createHome({ ...MANUAL_AUTH, aliases: { accounts: [], categories: [], tags: [{ id: 502, name: 'pes' }] } });
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

test('an inactive tag named by ID or Alias fails the plan, and nothing is written', async () => {
  const path = join(home.dir, 'plan.json');
  writeFileSync(path, JSON.stringify({ transactions: [{ id: 'bbbb2222', action: 'import', category: 10, tags: [502, 'pes'] }] }));

  const result = await runCli(['entries', 'import', 'run', '-a', '201', '--since', SINCE, '--plan', path, '--yes'], { home, api });

  expect(result.exitCode).toBe(1);
  const inactive = 'bbbb2222: The tag "Pessoal" (502) is inactive, so the web app does not offer it.';
  expect(result.stderr.split('\n').filter((line) => line.startsWith(inactive))).toHaveLength(2);
  expect(mutations(api)).toEqual([]);
});
