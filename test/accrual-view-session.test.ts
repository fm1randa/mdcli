import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, EMPTY_ENTRIES_RESPONSE, SESSION_RESPONSE, type SessionResponse } from './fixtures.js';
import { INVEST_ROWS, SPEND_ROWS } from './budget-fixtures.js';
import { createHome, MANUAL_AUTH, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';

// #407: the web sends regime "ca" on the budget (metasOrcamentoV2, mdb.js 43957-43960) and on the
// reports unless usuario.conta.config.visaoCompetencia is on, so the CLI refuses --regime accrual
// then. Whether the view is on comes from GET /frontend/sessao; a read that fails is reported as
// that failure, never as "the view is off" nor as the web's default preferences.

let api: MockApi;
let home: TestHome;

const ACCRUAL_OFF = 'The accrual view is off for this account';

function session(visaoCompetencia: boolean): SessionResponse {
  const { ngInit } = SESSION_RESPONSE.payload;
  return {
    ...SESSION_RESPONSE,
    payload: { ngInit: { ...ngInit, usuario: { ...ngInit.usuario, conta: { config: { ...ngInit.usuario.conta?.config, visaoCompetencia } } } } },
  };
}

const budgetCalls = () => api.requests.filter((r) => r.path === '/v2/lancamentos/metasorcamento');
const entryCalls = () => api.requests.filter((r) => r.path === '/v2/lancamentos');

const budget = (...extra: string[]) => runCli(['budget', '--month', '2026-11', '--regime', 'accrual', ...extra], { home, api });
const summary = (...extra: string[]) =>
  runCli(['entries', 'summary', '-a', '201', '-f', '2026-03-01', '-t', '2026-04-30', '--regime', 'accrual', ...extra], { home, api });

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v2/lancamentos/metasorcamento', (request) => (request.query.get('investimentos') === 'true' ? INVEST_ROWS : SPEND_ROWS));
  api.on('GET /v2/lancamentos', EMPTY_ENTRIES_RESPONSE);
  api.on('GET /v1/frontend/sessao', session(true));
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

describe('budget --regime accrual and the accrual view', () => {
  test('with the view off it is refused before any budget is read, like entries summary', async () => {
    api.on('GET /v1/frontend/sessao', session(false));

    const result = await budget();

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(`${ACCRUAL_OFF}. Turn it on in the web settings or use --regime cash.`);
    expect(budgetCalls()).toEqual([]);
  });

  test('with the view off --json writes the refusal as {"error"} on stderr', async () => {
    api.on('GET /v1/frontend/sessao', session(false));

    const result = await budget('--json');

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(JSON.parse(result.stderr).error).toStartWith(ACCRUAL_OFF);
  });

  test('with the view on the budget asks for regime co', async () => {
    const result = await budget('--json');

    expect(result.exitCode).toBe(0);
    expect(budgetCalls().map((r) => r.query.get('regime'))).toEqual(['co', 'co']);
  });
});

describe('a session state that cannot be read is reported as itself', () => {
  for (const [name, run, readCalls] of [
    ['budget', budget, budgetCalls],
    ['entries summary', summary, entryCalls],
  ] as const) {
    test(`${name}: an HTTP 500 shows the failed request, not the accrual view`, async () => {
      api.fail('GET /v1/frontend/sessao', 500, { message: 'session down' });

      const result = await run();

      expect(result.exitCode).toBe(1);
      expect(result.output).toContain('API request failed (GET /v1/frontend/sessao?uid=42): 500');
      expect(result.output).not.toContain(ACCRUAL_OFF);
      expect(readCalls()).toEqual([]);
    });

    test(`${name}: an expired session that cannot be renewed asks to log in again`, async () => {
      api.fail('GET /v1/frontend/sessao', 401, { message: 'expired' });

      const result = await run();

      expect(result.exitCode).toBe(1);
      expect(result.output).toContain('The API rejected the saved credentials (401). Run "mdcli auth login" to re-authenticate.');
      expect(result.output).not.toContain(ACCRUAL_OFF);
    });

    test(`${name}: without credentials it says so, as without --regime`, async () => {
      home.cleanup();
      home = createHome({});

      const result = await run();

      expect(result.exitCode).toBe(1);
      expect(result.output).toContain('Not authenticated. Run "mdcli auth login" first.');
      expect(result.output).not.toContain(ACCRUAL_OFF);
    });

    test(`${name}: a state that is not the logged-in app is an error, not an account with the view off`, async () => {
      api.on('GET /v1/frontend/sessao', { ...session(true), branch: 'signin' });

      const result = await run();

      expect(result.exitCode).toBe(1);
      expect(result.output).toContain('The web session could not be read');
      expect(result.output).not.toContain(ACCRUAL_OFF);
    });
  }

  test('entries list does not fall back to default preferences when the read fails', async () => {
    api.fail('GET /v1/frontend/sessao', 500, { message: 'session down' });

    const result = await runCli(['entries', 'list', '-a', '201', '-f', '2026-01-01', '-t', '2026-01-31', '--json'], { home, api });

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('API request failed (GET /v1/frontend/sessao?uid=42): 500');
    expect(entryCalls()).toEqual([]);
  });
});
