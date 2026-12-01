import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, localDay, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE } from './fixtures.js';
import { SINCE } from './import-harness.js';
import { openSyncRun } from './sync-run-harness.js';
import type { ConnectionsResponse } from '../src/types/index.js';

// Fictional ids. 201 and 202 are Conta Teste and Cartão Teste in the account fixture.
// The health fields come in the GET's shape: ISO timestamps (UTC), a connector object, and
// `canLoadTransactions` per account (issue #367).

/** Local noon of a day relative to the pinned today, as the API's UTC ISO timestamp. */
function noon(offset: number): string {
  return new Date(`${localDay(offset)}T12:00:00`).toISOString();
}

const PARTIAL_DESCRIPTION = 'Algumas contas não foram atualizadas';

/** A Connection that synced today, but only partly, and whose card account cannot load transactions. */
function partialConnection(): ConnectionsResponse {
  return [
    {
      id: 501,
      status: 'UPDATED',
      executionStatus: 'PARTIAL_SUCCESS',
      statusDescription: PARTIAL_DESCRIPTION,
      lastUpdatedAt: noon(0),
      nextUpdateAt: noon(1),
      connector: { name: 'Banco Teste', isOpenFinance: true },
      accounts: [
        { id: 301, type: 'CONTA CORRENTE', conta: 201, canLoadTransactions: true, lastVerifiedAt: noon(0) },
        { id: 302, type: 'CARTAOCREDITO', conta: 202, canLoadTransactions: false, lastVerifiedAt: noon(-100) },
      ],
    },
  ];
}

/** A clean Connection: SUCCESS today, every account loads. */
function cleanConnection(lastUpdatedAt: string, status = 'UPDATED'): ConnectionsResponse {
  return [
    {
      id: 501,
      status,
      executionStatus: 'SUCCESS',
      statusDescription: null,
      lastUpdatedAt,
      nextUpdateAt: noon(1),
      connector: { name: 'Banco Teste', isOpenFinance: false },
      accounts: [{ id: 301, type: 'CONTA CORRENTE', conta: 201, canLoadTransactions: true, lastVerifiedAt: lastUpdatedAt }],
    },
  ];
}

describe('sync list shows how each connection last synced', () => {
  let api: MockApi;
  let home: TestHome;

  beforeEach(() => {
    api = startMockApi();
    api.on('GET /v1/integracao/connections', partialConnection());
    api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
    home = createHome(MANUAL_AUTH);
  });

  afterEach(() => {
    api.stop();
    home.cleanup();
  });

  test('the table shows the executionStatus, its description, the last update, and a suspended account', async () => {
    const result = await runCli(['sync', 'list'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Last update');
    const lines = result.stdout.split('\n');
    const conta = lines.find((line) => line.includes('301'));
    const card = lines.find((line) => line.includes('302'));
    expect(conta).toContain('UPDATED (PARTIAL_SUCCESS)');
    expect(conta).toContain(`${localDay(0)} 12:00`);
    expect(card).toContain('UPDATED (PARTIAL_SUCCESS)');
    expect(result.stdout).toContain(PARTIAL_DESCRIPTION);
    expect(result.stdout.match(/Sync suspended \(cannot load transactions\)/g)).toHaveLength(1);
    const cardIndex = lines.findIndex((line) => line.includes('302'));
    expect(lines.slice(cardIndex, cardIndex + 3).join('\n')).toContain('Sync suspended');
    expect(mutations(api)).toHaveLength(0);
  });

  test('--json adds the health fields to each connection and account', async () => {
    const result = await runCli(['sync', 'list', '--json'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toEqual({
      connections: [
        {
          id: 501,
          status: 'UPDATED',
          accounts: [
            {
              connectionAccount: 301,
              accountId: 201,
              accountName: 'Conta Teste',
              type: 'CONTA CORRENTE',
              canLoadTransactions: true,
              lastVerifiedAt: noon(0),
            },
            {
              connectionAccount: 302,
              accountId: 202,
              accountName: 'Cartão Teste',
              type: 'CARTAOCREDITO',
              canLoadTransactions: false,
              lastVerifiedAt: noon(-100),
            },
          ],
          executionStatus: 'PARTIAL_SUCCESS',
          statusDescription: PARTIAL_DESCRIPTION,
          lastUpdatedAt: noon(0),
          nextUpdateAt: noon(1),
          connectorName: 'Banco Teste',
          isOpenFinance: true,
        },
      ],
    });
  });
});

describe('sync run does not report a clean finish for a partial Sync', () => {
  test('PARTIAL_SUCCESS is reported as finished with problems, with its description', async () => {
    const { api, home, connections } = openSyncRun();
    try {
      const updating: ConnectionsResponse = [{ ...cleanConnection(noon(-1))[0], status: 'UPDATING' }];
      connections(cleanConnection(noon(-1)), updating, partialConnection());

      const result = await runCli(['sync', 'run', '201', '--yes'], { home, api });

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain(
        `Sync finished with problems: 501 UPDATED (PARTIAL_SUCCESS): ${PARTIAL_DESCRIPTION}. The statement may be incomplete.`,
      );
      expect(result.stdout).not.toContain('Sync finished: connection 501');
      expect(mutations(api).map((r) => r.path)).toEqual(['/v1/integracao/connection/update/501']);
    } finally {
      api.stop();
      home.cleanup();
    }
  });

  test('SUCCESS is still a clean finish', async () => {
    const { api, home, connections } = openSyncRun();
    try {
      const updating: ConnectionsResponse = [{ ...cleanConnection(noon(-1))[0], status: 'UPDATING' }];
      connections(cleanConnection(noon(-1)), updating, cleanConnection(noon(0)));

      const result = await runCli(['sync', 'run', '201', '--yes'], { home, api });

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('Sync finished: connection 501 UPDATED.');
      expect(result.stdout).not.toContain('with problems');
    } finally {
      api.stop();
      home.cleanup();
    }
  });
});

describe('entries import list warns on stderr when the connection may be behind', () => {
  let api: MockApi;
  let home: TestHome;

  beforeEach(() => {
    api = startMockApi();
    api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
    api.on('GET /v1/integracao/account/301/transactions', { inicio: SINCE, fim: localDay(0), saldo: 0, lancamentos: [] });
    api.on('GET /v1/integracao/account/302/transactions', { inicio: SINCE, fim: localDay(0), saldo: 0, lancamentos: [] });
    api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
    home = createHome(MANUAL_AUTH);
  });

  afterEach(() => {
    api.stop();
    home.cleanup();
  });

  async function importList(account: string) {
    const result = await runCli(['entries', 'import', 'list', '-a', account, '--since', SINCE, '--json'], { home, api });
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ transactions: [] });
    return result.stderr;
  }

  test('a partial Sync warns with its executionStatus and description', async () => {
    api.on('GET /v1/integracao/connections', partialConnection());

    const stderr = await importList('201');

    expect(stderr).toContain(
      `Connection 501 last synced with PARTIAL_SUCCESS: ${PARTIAL_DESCRIPTION}; the statement may be incomplete.`,
    );
    expect(stderr).not.toContain('cannot load transactions');
    expect(stderr).not.toContain('was not updated today');
  });

  test('an account that cannot load transactions warns that its Sync is suspended', async () => {
    api.on('GET /v1/integracao/connections', partialConnection());

    const stderr = await importList('202');

    expect(stderr).toContain(
      'Connection 501 cannot load transactions for this account (sync suspended); the statement may be incomplete.',
    );
  });

  test('a connection last updated yesterday warns that it was not updated today', async () => {
    api.on('GET /v1/integracao/connections', cleanConnection(noon(-1)));

    const stderr = await importList('201');

    expect(stderr).toContain(
      `Connection 501 was not updated today (last update ${localDay(-1)} 12:00); the statement may be missing recent transactions.`,
    );
    expect(stderr).not.toContain('last synced with');
  });

  test('an OUTDATED connection warns that it is outdated', async () => {
    api.on('GET /v1/integracao/connections', cleanConnection(noon(0), 'OUTDATED'));

    const stderr = await importList('201');

    expect(stderr).toContain('Connection 501 is OUTDATED; the statement may be incomplete.');
    expect(stderr).not.toContain('was not updated today');
  });

  test('a connection that synced cleanly today prints no warning', async () => {
    api.on('GET /v1/integracao/connections', cleanConnection(noon(0)));

    const stderr = await importList('201');

    expect(stderr).toBe('');
  });
});
