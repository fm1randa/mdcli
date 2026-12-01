import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE } from './fixtures.js';

// Fictional ids. 201 and 202 are Conta Teste and Cartão Teste in the account fixture.
// 4242 is not in that registry. Connection 502 omits status; 303 omits type;
// 9004 omits the linked Account (`conta`).
const CONNECTIONS = [
  {
    id: 501,
    status: 'UPDATED',
    accounts: [
      { id: 301, type: 'CONTA CORRENTE', conta: 201 },
      { id: 302, type: 'CARTAOCREDITO', conta: 202 },
    ],
  },
  {
    id: 502,
    accounts: [
      { id: 303, conta: 4242 },
      { id: 9004 },
    ],
  },
];

const SYNC_LIST_JSON = {
  connections: [
    {
      id: 501,
      status: 'UPDATED',
      accounts: [
        { connectionAccount: 301, accountId: 201, accountName: 'Conta Teste', type: 'CONTA CORRENTE', canLoadTransactions: null, lastVerifiedAt: null },
        { connectionAccount: 302, accountId: 202, accountName: 'Cartão Teste', type: 'CARTAOCREDITO', canLoadTransactions: null, lastVerifiedAt: null },
      ],
      executionStatus: null,
      statusDescription: null,
      lastUpdatedAt: null,
      nextUpdateAt: null,
      connectorName: null,
      isOpenFinance: null,
    },
    {
      id: 502,
      status: null,
      accounts: [
        { connectionAccount: 303, accountId: 4242, accountName: null, type: null, canLoadTransactions: null, lastVerifiedAt: null },
        { connectionAccount: 9004, accountId: null, accountName: null, type: null, canLoadTransactions: null, lastVerifiedAt: null },
      ],
      executionStatus: null,
      statusDescription: null,
      lastUpdatedAt: null,
      nextUpdateAt: null,
      connectorName: null,
      isOpenFinance: null,
    },
  ],
};

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/integracao/connections', CONNECTIONS);
  api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

describe('sync list', () => {
  test('prints the connections as JSON and only reads connections and the account registry', async () => {
    const result = await runCli(['sync', 'list', '--json'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.startsWith('{')).toBe(true);
    expect(JSON.parse(result.stdout)).toEqual(SYNC_LIST_JSON);
    expect(api.requests.map((r) => `${r.method} ${r.path}`).sort()).toEqual([
      'GET /v1/cadastros/contas',
      'GET /v1/integracao/connections',
    ]);
    const accountsCall = api.requests.find((r) => r.path === '/v1/cadastros/contas');
    expect(accountsCall?.query.get('meta')).toBe('true');
    expect(accountsCall?.query.get('paginate')).toBe('false');
    expect(mutations(api)).toHaveLength(0);
  });

  test('prints one row per connection account, with the account name or that it has no account', async () => {
    const result = await runCli(['sync', 'list'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('Connection');
    expect(result.stdout).toContain('Status');
    expect(result.stdout).toContain('Type');
    expect(result.stdout).toContain('Connection account');
    expect(result.stdout).toContain('Account');

    const lines = result.stdout.split('\n');
    const conta = lines.find((line) => line.includes('301'));
    const card = lines.find((line) => line.includes('302'));
    const unknown = lines.find((line) => line.includes('303'));
    const unlinked = lines.find((line) => line.includes('9004'));

    expect(conta).toContain('501');
    expect(conta).toContain('UPDATED');
    expect(conta).toContain('CONTA CORRENTE');
    expect(conta).toContain('Conta Teste');

    expect(card).toContain('501');
    expect(card).toContain('UPDATED');
    expect(card).toContain('CARTAOCREDITO');
    expect(card).toContain('Cartão Teste');

    expect(unknown).toContain('502');
    expect(unknown).not.toContain('UPDATED');
    expect(unknown).not.toContain('CONTA');
    expect(unknown).not.toContain('Conta Teste');
    expect(unknown).not.toContain('4242');

    expect(unlinked).toContain('502');
    expect(unlinked).toContain('No account');
    expect(result.stdout).not.toContain('"connections"');
  });

  test('a connection with no connection account still gets a row with its id and status', async () => {
    api.on('GET /v1/integracao/connections', [...CONNECTIONS, { id: 503, status: 'LOGIN_ERROR', accounts: [] }]);

    const result = await runCli(['sync', 'list'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Connections (3)');
    const row = result.stdout.split('\n').find((line) => line.startsWith('│') && line.includes('503'));
    expect(row).toContain('LOGIN_ERROR');
    expect(row).not.toContain('No account');
  });

  test('without login, fails with the same message as the other commands and calls nothing', async () => {
    const loggedOut = createHome({});
    try {
      const text = await runCli(['sync', 'list'], { home: loggedOut, api });
      expect(text.exitCode).toBe(1);
      expect(text.stdout).toBe('');
      expect(text.stderr).toContain('Not authenticated. Run "mdcli auth login" first.');

      const json = await runCli(['sync', 'list', '--json'], { home: loggedOut, api });
      expect(json.exitCode).toBe(1);
      expect(json.stdout).toBe('');
      expect(JSON.parse(json.stderr)).toEqual({
        error: 'Not authenticated. Run "mdcli auth login" first.',
      });
      expect(api.requests).toHaveLength(0);
    } finally {
      loggedOut.cleanup();
    }
  });

  test('an API error names the method and path and prints nothing else on stdout', async () => {
    api.fail('GET /v1/integracao/connections', 500, { message: 'boom' });

    const json = await runCli(['sync', 'list', '--json'], { home, api });
    expect(json.exitCode).toBe(1);
    expect(json.stdout).toBe('');
    expect(JSON.parse(json.stderr)).toEqual({
      error: 'API request failed (GET /v1/integracao/connections): 500 Internal Server Error - {"message":"boom"}',
    });

    const text = await runCli(['sync', 'list'], { home, api });
    expect(text.exitCode).toBe(1);
    expect(text.stdout).toBe('');
    expect(text.stderr).toContain('✗ API request failed (GET /v1/integracao/connections): 500 Internal Server Error - {"message":"boom"}');
    expect(mutations(api)).toHaveLength(0);
  });

  test('rejects --connection and does not call the API', async () => {
    const result = await runCli(['sync', 'list', '--connection', '501'], { home, api });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("error: unknown option '--connection'");
    expect(result.stdout).toBe('');
    expect(api.requests).toHaveLength(0);
  });

  test('sync list help takes no --connection or --account and calls no API', async () => {
    const sync = await runCli(['sync', '--help'], { home, api });
    expect(sync.exitCode).toBe(0);

    const list = await runCli(['sync', 'list', '--help'], { home, api });
    expect(list.exitCode).toBe(0);
    expect(list.stdout).toContain('--json');
    expect(list.stdout).not.toContain('--connection');
    expect(list.stdout).not.toContain('--account');
    expect(api.requests).toHaveLength(0);
  });
});
