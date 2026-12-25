import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { localDay, mutations, runCli, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE } from './fixtures.js';
import { SINCE } from './import-harness.js';
import { openSyncRun, type SyncRun } from './sync-run-harness.js';
// A namespace import, so on a base without stuckSyncWarning this file fails by assertion (fails-on-main), not at load.
import * as connectionHealth from '../src/commands/connection-health.js';
import type { ConnectionHealth } from '../src/lib/payload.js';
import type { ConnectionsResponse } from '../src/types/index.js';

// Issue #499. Fictional ids: 201 and 202 are Conta Teste and Cartão Teste in the account fixture.

/** Local noon of a day relative to the pinned today, as the API's UTC ISO timestamp. */
function noon(offset: number): string {
  return new Date(`${localDay(offset)}T12:00:00`).toISOString();
}

/** A login that never ended: UPDATING, with the last Sync finished `lastUpdate` days from today. */
function updating(lastUpdate: number, auto = true): ConnectionsResponse[number] {
  return {
    id: 501,
    status: 'UPDATING',
    executionStatus: 'CREATED',
    statusDescription: 'Login em andamento',
    lastUpdatedAt: noon(lastUpdate),
    nextUpdateAt: noon(1),
    connector: { name: 'Banco Teste', auto },
    accounts: [{ id: 301, type: 'CONTA CORRENTE', conta: 201, canLoadTransactions: true }],
  };
}

const HEALTHY: ConnectionsResponse[number] = {
  id: 502,
  status: 'UPDATED',
  lastUpdatedAt: noon(-3),
  accounts: [{ id: 302, type: 'CARTAOCREDITO', conta: 202 }],
};

const STUCK = `Connection 501 seems stuck in UPDATING: no Sync has finished since ${localDay(-3)} 12:00, and no action is available while it syncs`;
const STUCK_AUTO = `${STUCK}; next automatic attempt: ${localDay(1)} 12:00.`;
const NOT_REQUESTED = 'No Sync requested for a connection that is already UPDATING: 501. Run sync list to follow it.';

let api: MockApi;
let home: TestHome;
let connections: SyncRun['connections'];

beforeEach(() => {
  ({ api, home, connections } = openSyncRun());
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

describe('sync list and a connection stuck in UPDATING', () => {
  test('says since when, that no action is available, and the next automatic attempt', async () => {
    connections([updating(-3), HEALTHY], []);

    const result = await runCli(['sync', 'list'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(STUCK_AUTO);
    expect(result.stdout.match(/seems stuck/g)).toHaveLength(1);
  });

  test('leaves the next attempt out when the connector does not sync by itself', async () => {
    connections([updating(-3, false)], []);

    const result = await runCli(['sync', 'list'], { home, api });

    expect(result.stdout).toContain(`${STUCK}.`);
    expect(result.stdout).not.toContain('next automatic attempt');
  });

  test('says nothing of a daily Sync in progress, nor on --json', async () => {
    connections([updating(-1)], []);

    const daily = await runCli(['sync', 'list'], { home, api });
    expect(daily.stdout).toContain('UPDATING');
    expect(daily.stdout).not.toContain('seems stuck');

    connections([updating(-3)], []);
    const json = await runCli(['sync', 'list', '--json'], { home, api });
    expect(JSON.parse(json.stdout)).toMatchObject({ connections: [{ id: 501, status: 'UPDATING', nextUpdateAt: noon(1) }] });
    expect(json.stderr).toBe('');
  });
});

describe('stuckSyncWarning', () => {
  const at = Date.parse('2026-03-10T12:00:00Z');
  const health = (lastUpdatedAt: string | null, nextAutoUpdateAt: string | null = null): ConnectionHealth => ({
    status: 'UPDATING', executionStatus: null, statusDescription: null, lastUpdatedAt, nextAutoUpdateAt, canLoadTransactions: null,
  });

  test('starts exactly 36 hours after the last finished Sync', () => {
    expect(connectionHealth.stuckSyncWarning(501, health('2026-03-09T00:00:00Z'), at)).toContain('parece presa');
    expect(connectionHealth.stuckSyncWarning(501, health('2026-03-09T00:00:00.001Z'), at)).toBeNull();
  });

  test('is silent when no Sync ever finished, since there is no date to count from', () => {
    expect(connectionHealth.stuckSyncWarning(501, health(null), at)).toBeNull();
  });

  test('names the next attempt only when it is still ahead', () => {
    const old = '2026-03-01T00:00:00Z';
    expect(connectionHealth.stuckSyncWarning(501, health(old, '2026-03-10T12:00:00.001Z'), at)).toContain('próxima tentativa automática');
    expect(connectionHealth.stuckSyncWarning(501, health(old, '2026-03-10T12:00:00Z'), at)).toEndWith('enquanto ela sincroniza.');
  });
});

describe('entries import and a connection stuck in UPDATING', () => {
  for (const command of ['list', 'run']) {
    test(`import ${command} warns on stderr`, async () => {
      api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
      api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
      api.on('GET /v1/integracao/account/301/transactions', { inicio: SINCE, fim: localDay(0), saldo: 0, lancamentos: [] });
      connections([updating(-3)], [updating(-3)]);

      const extra = command === 'list' ? ['--json'] : ['--ids', 'aaaaaaaa', '-c', '10', '--yes'];
      const result = await runCli(['entries', 'import', command, '-a', '201', '--since', SINCE, ...extra], { home, api });

      expect(result.stderr).toContain(STUCK_AUTO);
      expect(mutations(api)).toHaveLength(0);
    });
  }
});

describe('sync run and a connection already UPDATING', () => {
  // A Sync that a PUT did request would end at once, so a run that sends one fails here instead of waiting.
  const finished = (): ConnectionsResponse[number] => ({ ...updating(0), status: 'UPDATED', executionStatus: 'SUCCESS' });

  test('requests nothing for the account and exits 1, saying that it seems stuck', async () => {
    connections([updating(-3)], [finished()]);

    const result = await runCli(['sync', 'run', '201', '--yes', '--json'], { home, api });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(JSON.parse(result.stderr)).toEqual({ error: `${NOT_REQUESTED} ${STUCK_AUTO}` });
    expect(mutations(api)).toHaveLength(0);
  });

  test('a recent one is refused without the stuck sentence, before the prompt', async () => {
    connections([updating(0)], [finished()]);

    const result = await runCli(['sync', 'run', 'all'], { home, api, stdin: 'y\n' });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain(NOT_REQUESTED);
    expect(result.stderr).not.toContain('seems stuck');
    expect(mutations(api)).toHaveLength(0);
  });

  test('all leaves it out with a warning and syncs the others', async () => {
    connections([updating(-3), HEALTHY], [finished(), HEALTHY]);

    const result = await runCli(['sync', 'run', 'all', '--yes', '--json'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain(`${NOT_REQUESTED} ${STUCK_AUTO}`);
    expect(JSON.parse(result.stdout)).toMatchObject({ requested: true, timedOut: false, connections: [{ id: 502 }] });
    expect(mutations(api).map((request) => request.path)).toEqual(['/v1/integracao/connection/update/502']);
  });
});
