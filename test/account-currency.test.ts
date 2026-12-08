import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CHECKING_ACCOUNT, CURRENCIES_RESPONSE, entriesPage, SESSION_RESPONSE, type SessionResponse } from './fixtures.js';

// Issue #419: the web creates an account in the user's default currency
// (utilizacao.moeda, mdb.js 8548) and shows a figure with its account's
// currency symbol (moedaConta, mdb.js 19072-19077), or with the currency the
// view is in when no account owns it (mdb.js 46635). The CLI sent currency 1
// and printed R$ for every figure.

let api: MockApi;
let home: TestHome;

const DOLLAR_ACCOUNT = { ...CHECKING_ACCOUNT, id: 211, nome: 'Conta Dólar Teste', moeda: 2 };

/** A session whose default currency is `moeda` and whose picked currency (config.mdweb.moeda) is `picked`. */
function sessionIn(moeda: number | undefined, picked = moeda): SessionResponse {
  const { ngInit } = SESSION_RESPONSE.payload;
  return {
    ...SESSION_RESPONSE,
    payload: {
      ngInit: {
        ...ngInit,
        usuario: {
          ...ngInit.usuario,
          conta: { config: { ...ngInit.usuario.conta?.config, moeda } },
          config: { mdweb: picked === undefined ? {} : { moeda: { m: picked } } },
        },
      },
    },
  };
}

/** The output with the non-breaking space of the money format as a plain space. */
const plain = (text: string) => text.replace(/\u00a0/g, ' ');

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [...ACCOUNTS_RESPONSE.items, DOLLAR_ACCOUNT] });
  api.on('GET /v1/cadastros/contas/moedas', CURRENCIES_RESPONSE);
  api.on('POST /v1/cadastros/contas', (req) => ({ ...CHECKING_ACCOUNT, id: 2000, ...(req.body as object) }));
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

describe('accounts create', () => {
  test('creates the account in the user default currency and shows its balance in it', async () => {
    api.on('GET /v1/frontend/sessao', sessionIn(2));

    const result = await runCli(['accounts', 'create', '--name', 'Reserva', '--type', '100', '--balance', '150.25'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(mutations(api)[0].body).toMatchObject({ nome: 'Reserva', moeda: 2 });
    expect(plain(result.stdout)).toContain('Balance: US$ 150,25');
  });

  test('--currency wins over the user default currency', async () => {
    api.on('GET /v1/frontend/sessao', sessionIn(2));

    const result = await runCli(['accounts', 'create', '--name', 'Reserva', '--type', '100', '--balance', '10', '--currency', '3'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(mutations(api)[0].body).toMatchObject({ moeda: 3 });
    expect(plain(result.stdout)).toContain('Balance: € 10,00');
  });

  // The web never runs without its session state (#407): a create that cannot read the
  // user's default currency refuses instead of guessing one.
  test('refuses without writing when the session state cannot be read', async () => {
    api.fail('GET /v1/frontend/sessao', 500, { message: 'session down' });

    const result = await runCli(['accounts', 'create', '--name', 'Reserva', '--type', '100'], { home, api });

    expect(result.exitCode).toBe(1);
    expect(mutations(api)).toHaveLength(0);
  });

  // The symbol is read before the write: a failed read after the POST would fail a run that
  // already created the account, and a retry would create it twice.
  test('refuses without writing when the currency list cannot be read', async () => {
    api.on('GET /v1/frontend/sessao', sessionIn(2));
    api.fail('GET /v1/cadastros/contas/moedas', 500, { message: 'currencies down' });

    const result = await runCli(['accounts', 'create', '--name', 'Reserva', '--type', '100'], { home, api });

    expect(result.exitCode).toBe(1);
    expect(mutations(api)).toHaveLength(0);
    // Positive control: the run got as far as the currency list.
    expect(api.requests.filter((r) => r.path === '/v1/cadastros/contas/moedas')).toHaveLength(1);
  });
});

describe('figures in the account currency', () => {
  test('accounts list shows each balance with its own account currency', async () => {
    api.on('GET /v1/frontend/sessao', sessionIn(1, 2));
    api.on('GET /v2/lancamentos', { sum: [{ conta: 211, projetado: 1234.5, confirmado: 1000 }] });

    const result = await runCli(['accounts', 'list', '--at', '2026-10-16'], { home, api });

    expect(result.exitCode).toBe(0);
    const dollarRow = plain(result.stdout).split('\n').find((line) => line.includes('Conta Dólar Teste')) ?? '';
    expect(dollarRow).toContain('US$ 1.000,00');
    expect(dollarRow).toContain('US$ 1.234,50');
    // Conta Teste is in BRL and keeps the R$ format.
    const brlRow = plain(result.stdout).split('\n').find((line) => line.includes(' Conta Teste ')) ?? '';
    expect(brlRow).toContain('R$ 250,50');
  });

  test('entries list shows an entry and the total in the dollar account currency', async () => {
    api.on('GET /v1/frontend/sessao', sessionIn(1, 2));
    const entry = { id: 90, descricao: 'Compra Teste', conta: 211, categoria: 10, tipo: 'd', valor: -42.5, data: '2026-01-05', dataPrevista: '2026-01-05', status: 'conciliado' } as const;
    api.on('GET /v2/lancamentos', entriesPage([entry]));

    const result = await runCli(['entries', 'list', '-a', '211', '-f', '2026-01-01', '-t', '2026-01-31'], { home, api });

    expect(result.exitCode).toBe(0);
    const output = plain(result.stdout);
    expect(output.split('\n').find((line) => line.includes('Compra Teste'))).toContain('-US$ 42,50');
    expect(output).toContain('Total: -US$ 42,50');
  });

  test('a BRL-only run keeps the R$ format and does not read the currency list', async () => {
    const result = await runCli(['accounts', 'create', '--name', 'Reserva', '--type', '100', '--balance', '5'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(mutations(api)[0].body).toMatchObject({ moeda: 1 });
    expect(plain(result.stdout)).toContain('Balance: R$ 5,00');
    expect(api.requests.filter((r) => r.path === '/v1/cadastros/contas/moedas')).toHaveLength(0);
    // Positive control: the session the default currency comes from was read.
    expect(api.requests.filter((r) => r.path === '/v1/frontend/sessao')).toHaveLength(1);
  });
});
