import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { CashFlowMovementRow } from '../src/types/index.js';
import { ACCOUNTS_RESPONSE, CHECKING_ACCOUNT, CREDIT_CARD_ACCOUNT, CURRENCIES_RESPONSE, SAVINGS_ACCOUNT, SESSION_RESPONSE, sessionIn, sessionWithUsage } from './fixtures.js';
import { createHome, MANUAL_AUTH, offContract, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';

// #532: the web's Fluxo de caixa report (mdb.js 3869-3915, 44187-44503) reads
// GET /v2/lancamentos/relatorios/fluxo_caixa twice, for the balance before the
// period and for the movements in it, and adds up the accounts it shows.
const ROUTE = 'GET /v2/lancamentos/relatorios/fluxo_caixa';

let api: MockApi;
let home: TestHome;

/** A projected balance per account, and the movements of the period. */
function answers(opening: { conta: number | string; projetado: number }[], movements: CashFlowMovementRow[]): void {
  api.on(ROUTE, (request) => ({ sum: request.query.has('inicio') ? movements : opening }));
}

const reads = () => api.requests.filter((request) => request.path === '/v2/lancamentos/relatorios/fluxo_caixa');
const cli = (...args: string[]) => runCli(['cashflow', ...args], { home, api });

async function report(...args: string[]) {
  const result = await cli(...args, '--json');
  expect(result.stderr).toBe('');
  expect(result.exitCode).toBe(0);
  return JSON.parse(result.stdout);
}

/** The cells of each table row, without colors, borders and no-break spaces. */
const cells = (stdout: string): string[][] =>
  stdout
    .split('\n')
    .filter((line) => line.startsWith('│'))
    .map((line) => line.replaceAll('\u00a0', ' ').split('│').slice(1, -1).map((cell) => cell.trim()));

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [CHECKING_ACCOUNT, CREDIT_CARD_ACCOUNT, SAVINGS_ACCOUNT] });
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

describe('cashflow', () => {
  test('--json accumulates the balance from the one before the period, month by month', async () => {
    answers(
      [{ conta: 201, projetado: 1000 }, { conta: 204, projetado: 200.5 }],
      [
        { conta: 201, data: '2026-11', tipo: 'r', projetado: 3000 },
        { conta: 201, data: '2026-11', tipo: 'd', projetado: -1200.25 },
        { conta: 201, data: '2026-11', tipo: 'ts', projetado: -400 },
        { conta: 204, data: '2026-11', tipo: 'te', projetado: 400 },
        { conta: 201, data: '2027-01', tipo: 'd', projetado: -2100.75 },
      ]
    );

    const result = await cli('--from', '2026-11-01', '--to', '2027-01-31', '--json');

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      period: { start: '2026-11-01', end: '2027-01-31' },
      by: 'month',
      pending: false,
      openingBalance: 1200.5,
      rows: [
        { key: '2026-11', income: 3400, expenses: -1600.25, net: 1799.75, balance: 3000.25 },
        { key: '2026-12', income: 0, expenses: 0, net: 0, balance: 3000.25 },
        { key: '2027-01', income: 0, expenses: -2100.75, net: -2100.75, balance: 899.5 },
      ],
      total: { income: 3400, expenses: -3701, net: -301 },
      closingBalance: 899.5,
    });
  });

  test('sends the two reads the web sends', async () => {
    answers([], []);

    await report('--from', '2026-11-01', '--to', '2027-01-31');

    const queries = reads().map(({ query }) => Object.fromEntries(query));
    const common = { moeda: '1', status: '14', residuo: 'false', finalidade: '1', pagarReceber: 'true' };
    expect(queries).toHaveLength(2);
    expect(queries).toContainEqual({ ...common, fim: '2026-10-31', config: '{"groupBy":"conta"}' });
    expect(queries).toContainEqual({
      ...common,
      inicio: '2026-11-01',
      fim: '2027-01-31',
      transferenciasIntracaixa: 'true',
      config: '{"groupBy":"conta","groupByData":"month","groupByTipo":true}',
    });
  });

  test('--pending counts the overdue entries too, in both reads', async () => {
    answers([], []);

    expect((await report('--month', '2026-11', '--pending')).pending).toBe(true);
    expect(reads().map(({ query }) => query.get('status'))).toEqual(['15', '15']);
  });

  test('without a period it is the current month, one row per day', async () => {
    answers([{ conta: 201, projetado: 10 }], [{ conta: 201, data: '2026-02-28T00:00:00', tipo: 'd', projetado: -4 }]);

    const result = await runCli(['cashflow', '--json'], { home, api, extraEnv: { MDCLI_TODAY: '2026-02-10' } });

    const { by, period, rows } = JSON.parse(result.stdout);
    expect({ by, period }).toEqual({ by: 'day', period: { start: '2026-02-01', end: '2026-02-28' } });
    expect(rows).toHaveLength(28);
    expect(rows[0]).toEqual({ key: '2026-02-01', income: 0, expenses: 0, net: 0, balance: 10 });
    expect(rows[27]).toEqual({ key: '2026-02-28', income: 0, expenses: -4, net: -4, balance: 6 });
  });

  // getVisao (mdb.js 4001-4007): moment's whole months between the two days.
  test.each([
    ['2026-01-15', '2026-02-14', 'day', 31],
    ['2026-01-15', '2026-02-15', 'month', 2],
    ['2025-01-01', '2026-12-31', 'month', 24],
    ['2025-01-01', '2027-01-01', 'year', 3],
  ])('from %s to %s the web groups by %s', async (from, to, by, count) => {
    answers([], []);

    const result = await report('--from', from, '--to', to);

    expect(result.by).toBe(by);
    expect(result.rows).toHaveLength(count);
  });

  test('--by picks the grouping and reads a year row on its year', async () => {
    answers([], [{ conta: 201, data: '2027', tipo: 'r', projetado: 7 }]);

    const { rows } = await report('--from', '2026-12-01', '--to', '2027-01-31', '--by', 'year');

    expect(rows.map((row: { key: string; balance: number }) => [row.key, row.balance])).toEqual([['2026', 0], ['2027', 7]]);
  });

  test('refuses an unknown --by before calling the API', async () => {
    const result = await cli('--by', 'week');

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Invalid --by "week". Use day, month, or year.');
    expect(api.requests).toHaveLength(0);
  });

  test('the table shows the opening balance, the rows and the total', async () => {
    // 0.3 - 0.1 - 0.2 is -2.7e-17, which rounds to a -0 that would print as -R$ 0,00.
    answers(
      [{ conta: 201, projetado: 0.3 }],
      [
        { conta: 201, data: '2026-11', tipo: 'd', projetado: -0.1 },
        { conta: 201, data: '2026-12', tipo: 'd', projetado: -0.2 },
      ]
    );

    const result = await cli('--from', '2026-11-01', '--to', '2026-12-31');

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Cash flow 2026-11-01 → 2026-12-31');
    expect(cells(result.stdout)).toEqual([
      ['Period', 'Inflows', 'Outflows', 'Result', 'Balance'],
      ['Opening balance', '', '', '', 'R$ 0,30'],
      ['2026-11', 'R$ 0,00', '-R$ 0,10', '-R$ 0,10', 'R$ 0,20'],
      ['2026-12', 'R$ 0,00', '-R$ 0,20', '-R$ 0,20', 'R$ 0,00'],
      ['Total', 'R$ 0,00', '-R$ 0,30', '-R$ 0,30', 'R$ 0,00'],
    ]);
  });

  test('a figure below half a cent is zero, without a minus', async () => {
    answers([{ conta: 201, projetado: -0.001 }], []);

    const result = await cli('--month', '2026-11', '--by', 'month');

    expect(cells(result.stdout)[1]).toEqual(['Opening balance', '', '', '', 'R$ 0,00']);
  });

  test('--help explains the columns and the projection', async () => {
    const result = await cli('--help');

    expect(result.stdout).toContain("the accounts' balance on the day before the period");
    expect(result.stdout).toContain('Scheduled entries and projected invoices count');
  });
});

describe('the accounts cashflow adds up', () => {
  const opening = async (conta: number | string) => {
    answers([{ conta, projetado: 50 }], [{ conta, data: '2026-11', tipo: 'd', projetado: -20 }]);
    const { openingBalance, closingBalance } = await report('--month', '2026-11', '--by', 'month');
    return [openingBalance, closingBalance];
  };
  const other = { ...CHECKING_ACCOUNT, id: 300, nome: 'Conta Extra Teste' };

  test.each([
    ['a card, whose purchases leave the account through the invoice', { tipo: 'CARTAOCREDITO' }],
    ['an investment portfolio', { tipo: 'CARTEIRA_INVEST' }],
    ['an account whose balance is not available now', { liquidez: 2 }],
    ['an inactive account', { status: false }],
    ['an account in another currency', { moeda: 2 }],
  ])('%s stays out', async (_, change) => {
    api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [CHECKING_ACCOUNT, { ...other, ...change }] });

    expect(await opening(300)).toEqual([0, 0]);
    expect(await opening(201)).toEqual([50, 30]);
  });

  test.each([
    ['a closed account', { status: false, encerrada: true }],
    ['a payable account, whatever its liquidity', { tipoNovo: 5, liquidez: 0 }],
    ['a receivable account, whatever its liquidity', { tipoNovo: 50, liquidez: 0 }],
  ])('%s counts', async (_, change) => {
    api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [{ ...other, ...change }] });

    expect(await opening(300)).toEqual([50, 30]);
  });

  test('an account restricted to the user stays out', async () => {
    const { ngInit } = SESSION_RESPONSE.payload;
    api.on('GET /v1/frontend/sessao', {
      ...SESSION_RESPONSE,
      payload: { ngInit: { ...ngInit, usuario: { ...ngInit.usuario, permissoes: { restricoes: { contas: ['201'] } } } } },
    });

    expect(await opening(201)).toEqual([0, 0]);
    expect(await opening(204)).toEqual([50, 30]);
  });

  test('the rest of the budget goals counts only under the usage setting', async () => {
    expect(await opening('residuo')).toEqual([0, 0]);
    expect(reads().map(({ query }) => query.get('residuo'))).toEqual(['false', 'false']);

    api.on('GET /v1/frontend/sessao', sessionWithUsage({ residuo: true }));
    expect(await opening('residuo')).toEqual([50, 30]);
    expect(reads().slice(2).map(({ query }) => query.get('residuo'))).toEqual(['true', 'true']);
  });

  test.each([
    ['without a type', {}],
    ['with a null type', { tipo: null }],
    ['with an empty type', { tipo: '' }],
  ])('a row %s counts only in the result, as on the web', async (_, tipo) => {
    answers([], [{ conta: 201, data: '2026-11', ...tipo, projetado: -20 }]);

    const { total } = await report('--month', '2026-11', '--by', 'month');

    expect(total).toEqual({ income: 0, expenses: 0, net: -20 });
  });

  test('reads and shows the currency picked in the web', async () => {
    api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [CHECKING_ACCOUNT, { ...other, moeda: 2 }] });
    api.on('GET /v1/cadastros/contas/moedas', CURRENCIES_RESPONSE);
    api.on('GET /v1/frontend/sessao', sessionIn(1, 2));
    answers([{ conta: 201, projetado: 9 }, { conta: 300, projetado: 50 }], []);

    const result = await cli('--month', '2026-11', '--by', 'month');

    expect(reads().map(({ query }) => query.get('moeda'))).toEqual(['2', '2']);
    expect(cells(result.stdout)[1]?.[4]).toBe('US$ 50,00');
  });
});

describe('a cash flow answer in another format', () => {
  test.each([
    [{ sum: [{ conta: 201, projetado: '50', data: '2026-11', tipo: 'd' }] }, 'sum[0].projetado: expected a number, received "50"'],
    [{ list: [] }, 'sum: expected a list, received nothing (missing field)'],
    [{ sum: [{ conta: 201, projetado: 50, data: '11/2026', tipo: 'd' }] }, 'API returned a response in an unexpected shape (GET /v2/lancamentos/relatorios/fluxo_caixa)'],
  ])('%j stops the command instead of printing a wrong balance', async (body, message) => {
    api.on(ROUTE, offContract(body));

    const result = await cli('--month', '2026-11');

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain(message);
  });
});
