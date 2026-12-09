import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, MANUAL_AUTH, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import {
  ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, CHECKING_ACCOUNT, CURRENCIES_RESPONSE, SAVINGS_ACCOUNT, SAVINGS_GOALS, entriesPage, sessionIn,
} from './fixtures.js';
import { BUDGET_EXTRA_CATEGORIES, INVEST_ROWS, SPEND_ROWS } from './budget-fixtures.js';
import { GOALS_TODAY, goalBalanceAt, goalMovements } from './goals-fixtures.js';

// #430: the figures #424 put in a currency other than BRL, in the commands the first tests
// left on BRL. budget is in the currency the view is in (config.mdweb.moeda), goals list in
// the user's default currency, and accounts update in the account's own.

let api: MockApi;
let home: TestHome;

const DOLLAR_ACCOUNT = { ...CHECKING_ACCOUNT, id: 211, nome: 'Conta Dólar Teste', moeda: 2, saldoInicial: 75.5 };
// A currency the list lacks: the web's filter prints its figures without a symbol.
const UNLISTED_ACCOUNT = { ...CHECKING_ACCOUNT, id: 212, nome: 'Conta Sem Moeda Teste', moeda: 99 };

/** The output with the non-breaking space of the money format as a plain space. */
const plain = (text: string) => text.replace(/\u00a0/g, ' ');

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [...ACCOUNTS_RESPONSE.items, SAVINGS_ACCOUNT, DOLLAR_ACCOUNT, UNLISTED_ACCOUNT] });
  api.on('GET /v1/cadastros/contas/moedas', CURRENCIES_RESPONSE);
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

describe('figures outside BRL (#430)', () => {
  test('budget shows its figures in the currency the view is in', async () => {
    api.on('GET /v1/frontend/sessao', sessionIn(1, 2));
    api.on('GET /v1/cadastros/categorias', { ...CATEGORIES_RESPONSE, items: [...CATEGORIES_RESPONSE.items, ...BUDGET_EXTRA_CATEGORIES] });
    api.on('GET /v2/lancamentos/metasorcamento', (request) => (request.query.get('investimentos') === 'true' ? INVEST_ROWS : SPEND_ROWS));

    const result = await runCli(['budget', '--month', '2026-11'], { home, api });

    expect(result.exitCode).toBe(0);
    const stdout = plain(result.stdout);
    expect(stdout).toContain('-US$ 3.000,00');
    expect(stdout).toContain('US$ 730,00');
    expect(stdout).not.toContain('R$');
  });

  test('goals list shows its figures in the user default currency', async () => {
    api.on('GET /v1/frontend/sessao', sessionIn(2));
    api.on('GET /v1/metas/economia', SAVINGS_GOALS);
    for (const id of [7, 8]) {
      api.on(`GET /v1/metas/economia/${id}/lancamentos`, (request) =>
        goalMovements(id, request.query.get('inicio') ?? '', request.query.get('fim') ?? ''));
      api.on(`GET /v1/metas/economia/${id}/saldo`, (request) => goalBalanceAt(id, request.query.get('data') ?? ''));
    }

    const result = await runCli(['goals', 'list'], { home, api, extraEnv: { MDCLI_TODAY: GOALS_TODAY } });

    expect(result.exitCode).toBe(0);
    const meta = plain(result.stdout).split('\n').find((line) => line.includes('│ Meta Teste ')) ?? '';
    expect(meta).toContain('US$ 5.000,00');
    expect(meta).not.toContain('R$');
  });

  test('accounts update shows the balance in the account currency', async () => {
    api.on('PUT /v1/cadastros/contas/211', (req) => ({ ...DOLLAR_ACCOUNT, ...(req.body as object), banco: undefined }));

    const result = await runCli(['accounts', 'update', '211', '--name', 'Conta Dólar Teste 2'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(plain(result.stdout)).toContain('Balance: US$ 75,50');
  });

  test('entries list: an account the registry lacks is BRL, and a currency the list lacks has no symbol', async () => {
    api.on('GET /v1/frontend/sessao', sessionIn(1, 2));
    const entry = (id: number, conta: number, descricao: string) =>
      ({ id, descricao, conta, categoria: 10, tipo: 'd', valor: -42.5, data: '2026-01-05', dataPrevista: '2026-01-05', status: 'conciliado' } as const);
    api.on('GET /v2/lancamentos', entriesPage([entry(90, 211, 'Compra Dolar'), entry(91, 999, 'Compra Orfa'), entry(92, 212, 'Compra Sem Moeda')]));

    const result = await runCli(['entries', 'list', '-f', '2026-01-01', '-t', '2026-01-31'], { home, api });

    expect(result.exitCode).toBe(0);
    const row = (needle: string) => plain(result.stdout).split('\n').find((line) => line.includes(needle)) ?? '';
    expect(row('Compra Dolar')).toContain('-US$ 42,50');
    expect(row('Compra Orfa')).toContain('-R$ 42,50');
    expect(row('Compra Sem Moeda')).toContain(' -42,50 ');
  });
});
