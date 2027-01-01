import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE } from './fixtures.js';
import { candidate, CONNECTIONS, mockStatement, SINCE, type BankTransaction } from './import-harness.js';
import type { Entry } from '../src/types/index.js';
import type { GroupRow } from './api-routes.js';

// A group that is not reconciled, with the date and value of a Bank Transaction (#557): the import only
// warns. Fictional ids: 201 is Conta Teste (connection account 301).

const TX1 = 'aaaa1111-1111-4000-8000-000000000001';
const TX2 = 'bbbb2222-2222-4000-8000-000000000002';
const GROUP = '4242GL2026-10-08';
const WARNING = `aaaa1111: unreconciled group with the same date and value (${GROUP}). Importing the transaction may duplicate what it already records; check the web app first.`;

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/integracao/connections', CONNECTIONS);
  api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/lancamentos/duplicidade', {});
  api.on('POST /v1/integracao/transactions/markImported', {});
  api.on('POST /v1/lancamentos/conciliacao', {});
  api.on('POST /v1/lancamentos/importar', {});
  mockStatement(api, [bank(TX1), bank(TX2, { valor: -45 })]);
  entries([group()]);
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

function bank(integrationId: string, fields: Partial<BankTransaction> = {}): BankTransaction {
  return { integrationId, descricao: 'Mercado Ficticio', valor: -30, data: '2026-10-08', moeda: 1, ...fields };
}

function group(fields: Partial<GroupRow> = {}): GroupRow {
  return {
    id: GROUP,
    descricao: 'Mercado parte 1, Mercado parte 2',
    valor: -30,
    data: '2026-10-08',
    dataPrevista: '2026-10-08',
    status: 'nconciliado',
    conta: 201,
    ...fields,
  };
}

function entries(list: (Entry | GroupRow)[]): void {
  api.on('GET /v2/lancamentos', { list, meta: { total: list.length, page: 1, pageSize: 500 } });
}

function cli(command: 'list' | 'run', args: string[]) {
  return runCli(['entries', 'import', command, '-a', '201', '--since', SINCE, ...args], { home, api });
}

/** The Bank Transactions the runs wrote as new Entries or links. */
function written(): unknown[] {
  return mutations(api).flatMap(({ body }) => (body as { lancamentos?: unknown[] }).lancamentos ?? []);
}

describe('entries import list: an unreconciled group with the date and value of a transaction', () => {
  test('warns and leaves the transaction new', async () => {
    const json = await cli('list', ['--json']);
    expect(json.exitCode).toBe(0);
    const [row, other] = JSON.parse(json.stdout).transactions;
    expect(row).toMatchObject({ action: 'import', entry: null, alreadyConciliated: false, candidates: [], unreconciledGroups: [GROUP] });
    expect(row).not.toHaveProperty('conciliatedGroup');
    expect(other).not.toHaveProperty('unreconciledGroups');
    expect(json.stderr).toContain(WARNING);

    const text = await cli('list', []);
    expect(text.stderr).toContain(WARNING);
    expect(text.stderr).not.toContain('bbbb2222');
  });

  test('names every group that matches, with --auto-link never too', async () => {
    entries([group(), group({ id: '4343GL2026-10-08', status: 'confirmado' })]);

    const result = await cli('list', ['--json', '--auto-link', 'never']);

    expect(JSON.parse(result.stdout).transactions[0].unreconciledGroups).toEqual([GROUP, '4343GL2026-10-08']);
    expect(result.stderr).toContain(`(${GROUP}, 4343GL2026-10-08)`);
  });

  test('warns only for the same date and value, and not when a reconciled group records the transaction', async () => {
    const reconciled = group({ id: '4343GL2026-10-08', status: 'conciliado' });
    for (const list of [
      [group({ dataPrevista: '2026-10-07' })],
      [group({ valor: -31 })],
      [group(), reconciled],
    ]) {
      entries(list);
      const result = await cli('list', ['--json']);
      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout).transactions[0]).not.toHaveProperty('unreconciledGroups');
      expect(result.stderr).not.toContain('unreconciled group');
    }

    // The control: the same rows warn once the group matches and nothing reconciled records the transaction.
    entries([group()]);
    expect((await cli('list', ['--json'])).stderr).toContain(WARNING);
  });

  test('an open entry is still linked, and the warning names the group', async () => {
    entries([group(), candidate({ id: 7, descricao: 'Aberto', valor: -30, dataPrevista: '2026-10-08' })]);

    const result = await cli('list', ['--json']);

    expect(JSON.parse(result.stdout).transactions[0]).toMatchObject({ action: 'conciliate', entry: 7, unreconciledGroups: [GROUP] });
    expect(result.stderr).toContain(WARNING);
  });
});

describe('entries import run: an unreconciled group with the date and value of a transaction', () => {
  test('the dry run warns about the imported transaction only, in text and --json', async () => {
    const args = ['--ids', 'aaaa1111,bbbb2222', '-c', '10', '--dry-run'];

    const json = await cli('run', [...args, '--json']);
    const { imported } = JSON.parse(json.stdout);
    expect(imported).toHaveLength(2);
    expect(imported[0]).toMatchObject({ prefix: 'aaaa1111', unreconciledGroups: [GROUP] });
    expect(imported[1]).not.toHaveProperty('unreconciledGroups');
    expect(json.stderr).toContain(WARNING);

    const text = await cli('run', args);
    expect(text.stderr).toContain(WARNING);
    expect(text.stderr).not.toContain('bbbb2222');

    const other = await cli('run', ['--ids', 'bbbb2222', '-c', '10', '--dry-run']);
    expect(other.exitCode).toBe(0);
    expect(other.stderr).not.toContain('unreconciled group');
    expect(mutations(api)).toEqual([]);
  });

  test('the list output is still a plan, and the run warns and writes the same request as without the group', async () => {
    const listed = JSON.parse((await cli('list', ['--json'])).stdout);
    listed.transactions = [{ ...listed.transactions[0], category: '10' }];
    const path = join(home.dir, 'plan.json');
    writeFileSync(path, JSON.stringify(listed));

    const result = await cli('run', ['--plan', path, '--yes']);
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain(WARNING);
    const warned = written();
    expect(warned).toEqual([expect.objectContaining({ integrationId: TX1 })]);

    entries([]);
    const plain = await cli('run', ['--plan', path, '--yes']);
    expect(plain.stderr).not.toContain('unreconciled group');
    expect(written()).toEqual([...warned, ...warned]);
  });
});
