import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE } from './fixtures.js';
import { BUDGET_EXTRA_CATEGORIES, SPEND_ROWS } from './budget-fixtures.js';
import { createHome, MANUAL_AUTH, runCli, startMockApi, type MockApi, type RecordedRequest, type TestHome } from './helpers.js';

// `budget set --json` that writes: it saves once, prints what it saved, and reads no currency
// list, since the JSON carries no formatted figure.

let api: MockApi;
let home: TestHome;

const ARGS = ['budget', 'set', '--category', '40', '--value', '-50', '--month', '2026-11', '--json', '--dangerously-skip-confirmation'];

function posts(): RecordedRequest[] {
  return api.requests.filter((request) => request.method === 'POST' && request.path === '/v1/metas/orcamento');
}

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
  api.on('GET /v1/cadastros/categorias', { ...CATEGORIES_RESPONSE, items: [...CATEGORIES_RESPONSE.items, ...BUDGET_EXTRA_CATEGORIES] });
  api.on('GET /v2/lancamentos/metasorcamento', SPEND_ROWS);
  api.on('POST /v1/metas/orcamento', {});
  api.fail('GET /v1/cadastros/contas/moedas', 500, { message: 'currencies down' });
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

describe('budget set --json --dangerously-skip-confirmation', () => {
  test('saves once and prints what it saved, without reading the currency list', async () => {
    const result = await runCli(ARGS, { home, api });

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ saved: true, categoryId: 40, tipo: 'd', meta: -50, months: ['2026-11'] });
    expect(posts()).toHaveLength(1);
    expect(posts()[0].body).toEqual({ metas: [{ meta: -50, categoria: 40, tipo: 'd', datas: ['2026-11-01'], sobreescrever: false }] });
    expect(api.requests.filter((request) => request.path === '/v1/cadastros/contas/moedas')).toHaveLength(0);
  });

  test('a 422 with conflitos fails with the conflict and prints no saved body', async () => {
    api.fail('POST /v1/metas/orcamento', 422, { conflitos: ['A soma da categoria Outros deve ser maior ou igual a soma das filhas'] });

    const result = await runCli(ARGS, { home, api });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('A soma da categoria Outros deve ser maior ou igual a soma das filhas');
    expect(posts()).toHaveLength(1);
  });
});
