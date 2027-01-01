import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHome, MANUAL_AUTH, mutations, offContract, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE } from './fixtures.js';
import { FakeEditor } from './import-edit-harness.js';
import { candidate, CONNECTIONS, mockStatement, SINCE, type BankTransaction } from './import-harness.js';
import type { Entry } from '../src/types/index.js';
import type { GroupRow } from './api-routes.js';

// Once a Bank Transaction is linked to several Entries, the server lists one reconciled row in their
// place, with a text id `<number>GL<date>` and no integrationId (#554). Fictional ids: 201 is Conta
// Teste (connection account 301) and 202 is Cartão Teste (connection account 302).

const TX1 = 'aaaa1111-1111-4000-8000-000000000001';
const TX2 = 'bbbb2222-2222-4000-8000-000000000002';
const GROUP = '4242GL2026-10-08';

let api: MockApi;
let home: TestHome;
let fake: FakeEditor;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/integracao/connections', CONNECTIONS);
  api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/lancamentos/duplicidade', {});
  api.on('POST /v1/integracao/transactions/markImported', {});
  api.on('POST /v1/lancamentos/conciliacao', {});
  api.on('POST /v1/lancamentos/importar', {});
  mockStatement(api, [bank(TX1)]);
  entries([group()]);
  home = createHome(MANUAL_AUTH);
  fake = new FakeEditor();
});

afterEach(() => {
  api.stop();
  home.cleanup();
  fake.cleanup();
});

function bank(integrationId: string, fields: Partial<BankTransaction> = {}): BankTransaction {
  return { integrationId, descricao: 'Mercado Ficticio', valor: -30, data: '2026-10-08', moeda: 1, ...fields };
}

/** The row of a Group. Its planned date is not the bank's, so only `dataEfetiva` can match it. */
function group(fields: Partial<GroupRow> = {}): GroupRow {
  return {
    id: GROUP,
    descricao: 'Mercado parte 1, Mercado parte 2',
    valor: -30,
    data: '2026-10-05',
    dataPrevista: '2026-10-05',
    dataEfetiva: '2026-10-08',
    status: 'conciliado',
    conta: 201,
    ...fields,
  };
}

function entries(list: (Entry | GroupRow)[]): void {
  api.on('GET /v2/lancamentos', { list, meta: { total: list.length, page: 1, pageSize: 500 } });
}

function cli(command: 'list' | 'run', args: string[], extraEnv?: Record<string, string>) {
  return runCli(['entries', 'import', command, '-a', '201', '--since', SINCE, ...args], { home, api, extraEnv });
}

interface Row {
  action: string;
  entry: number | null;
  alreadyConciliated: boolean;
  conciliatedGroup?: string;
  candidates: { id: number }[];
}

async function rows(args: string[] = []): Promise<Row[]> {
  const result = await cli('list', ['--json', ...args]);
  expect(result.exitCode).toBe(0);
  return JSON.parse(result.stdout).transactions;
}

function plan(item: Record<string, unknown>, args: string[] = []) {
  const path = join(home.dir, 'plan.json');
  writeFileSync(path, JSON.stringify({ transactions: [{ id: 'aaaa1111', ...item }] }));
  return cli('run', ['--plan', path, '--yes', ...args]);
}

/** The Bank Transactions the run wrote as new Entries or links. */
function written(): unknown[] {
  return mutations(api)
    .filter(({ path }) => path === '/v1/lancamentos/conciliacao' || path === '/v1/lancamentos/importar')
    .flatMap(({ body }) => (body as { lancamentos: unknown[] }).lancamentos);
}

const RECORDED = { action: 'skip', entry: null, alreadyConciliated: true, conciliatedGroup: GROUP, candidates: [] };
const NEW = { action: 'import', entry: null, alreadyConciliated: false, candidates: [] };

describe('entries import list: a transaction a reconciled group records', () => {
  test('is already conciliated and skipped, and the table names the group', async () => {
    expect(await rows()).toEqual([expect.objectContaining(RECORDED)]);

    const table = await cli('list', []);
    expect(table.stdout).toContain(`${GROUP} (already reconciled)`);
  });

  test('the sum of the values matches the bank value to the cent', async () => {
    mockStatement(api, [bank(TX1, { valor: -0.3 })]);
    entries([group({ valor: -0.1 + -0.2 })]);

    expect(await rows()).toEqual([expect.objectContaining(RECORDED)]);
  });

  test.each([
    ['another value', { valor: -31 }],
    ['another day', { dataEfetiva: '2026-10-07' }],
    ['a status other than reconciled', { status: 'confirmado' }],
    ['a text id that is not of a group', { id: '4242A2026-10-08' }],
    ['no date', { dataEfetiva: null, dataPrevista: '' }],
  ] as const)('a row with %s records nothing', async (_name, fields) => {
    entries([group(fields)]);

    const [row] = await rows();
    expect(row).toMatchObject(NEW);
    expect(row.conciliatedGroup).toBeUndefined();
  });

  test('a group without a value does not record a transaction of value zero', async () => {
    mockStatement(api, [bank(TX1, { valor: 0 })]);
    api.on('GET /v2/lancamentos', offContract({ list: [{ ...group(), valor: null }], meta: { total: 1, page: 1, pageSize: 500 } }));

    expect(await rows()).toEqual([expect.objectContaining(NEW)]);
  });

  test('one group records one transaction: an identical one is still new', async () => {
    mockStatement(api, [bank(TX1), bank(TX2)]);

    expect(await rows()).toEqual([expect.objectContaining(RECORDED), expect.objectContaining(NEW)]);
  });

  test('the group comes before an open entry, and after the entry that carries the transaction id', async () => {
    entries([candidate({ id: 7, descricao: 'Aberto', valor: -30, dataPrevista: '2026-10-08' }), group()]);
    expect(await rows()).toEqual([expect.objectContaining({ ...RECORDED, candidates: [expect.objectContaining({ id: 7 })] })]);

    mockStatement(api, [bank(TX1), bank(TX2)]);
    entries([group(), { ...candidate({ id: 8, descricao: 'Importado', valor: -30, dataPrevista: '2026-10-08' }), ...{ integrationId: TX1 } }]);
    expect(await rows()).toEqual([
      expect.objectContaining({ action: 'conciliate', entry: 8, alreadyConciliated: false }),
      expect.objectContaining({ action: 'skip', conciliatedGroup: GROUP }),
    ]);
  });

  test('the same document number picks the transaction', async () => {
    mockStatement(api, [bank(TX1), bank(TX2, { ndocumento: 'D2' })]);
    entries([group({ ndocumento: 'D2' })]);

    expect(await rows()).toEqual([expect.objectContaining(NEW), expect.objectContaining(RECORDED)]);
  });

  test('a group outside the search window is not read', async () => {
    expect(await rows(['--search-from', '2026-10-09'])).toEqual([expect.objectContaining(NEW)]);
    expect(await rows(['--search-to', '2026-10-07'])).toEqual([expect.objectContaining(NEW)]);
  });

  test('--auto-link never marks nothing, as the web, and the transaction can be imported', async () => {
    expect(await rows(['--auto-link', 'never'])).toEqual([expect.objectContaining(NEW)]);

    const result = await cli('run', ['--ids', 'aaaa1111', '-c', '10', '--auto-link', 'never', '--yes']);
    expect(result.exitCode).toBe(0);
    expect(written()).toEqual([expect.objectContaining({ integrationId: TX1 })]);
  });

  test('on a card the group matches by its competence date', async () => {
    api.on('GET /v1/integracao/connections', [
      { id: 501, status: 'UPDATED', accounts: [{ id: 302, type: 'CARTAOCREDITO', conta: 202 }] },
    ]);
    mockStatement(api, [bank(TX1)], { connectionAccount: 302 });
    // CardInvoiceEntry's id is a number; the row of a group is the exception.
    api.on('GET /v1/cartoes/202/fatura/2026-01-16', offContract({
      vencimento: '2026-01-16',
      fechamento: '2026-01-08',
      valor: -30,
      lancamentos: [{ ...group({ dataEfetiva: '2026-10-01' }), dataCompetencia: '2026-10-08' }],
    }));

    const result = await runCli(['entries', 'import', 'list', '-a', '202', '--since', SINCE, '--json'], { home, api });

    expect(JSON.parse(result.stdout).transactions).toEqual([expect.objectContaining(RECORDED)]);
  });
});

describe('entries import run: a transaction a reconciled group records', () => {
  test('--ids skips it, with --include-duplicates too', async () => {
    api.on('GET /v1/lancamentos/duplicidade', { '2026-10-08': [{ id: 77, valor: -30 }] });
    const args = ['--ids', 'aaaa1111', '-c', '10', '--include-duplicates', '--yes'];

    const json = await cli('run', [...args, '--json']);
    expect(JSON.parse(json.stdout)).toMatchObject({
      imported: [],
      conciliated: [],
      skipped: [{ prefix: 'aaaa1111', reason: 'conciliated' }],
    });

    const text = await cli('run', args);
    expect(text.stdout).toContain('aaaa1111 (already reconciled)');
    expect(written()).toEqual([]);
  });

  test('the list output is a plan that skips it', async () => {
    const listed = await cli('list', ['--json']);
    const path = join(home.dir, 'listed.json');
    writeFileSync(path, listed.stdout);

    const result = await cli('run', ['--plan', path, '--yes', '--json']);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).skipped).toEqual([{ integrationId: TX1, prefix: 'aaaa1111', reason: 'plan' }]);
    expect(written()).toEqual([]);
  });

  test('a plan that imports it, or conciliates it without an entry, is refused', async () => {
    for (const item of [{ action: 'import', category: 10 }, { action: 'conciliate' }]) {
      const result = await plan(item);

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(
        `aaaa1111: group ${GROUP} already records it (reconciled, same date and value). Skip it or, if the match is wrong, import only it with --ids and --auto-link never.`,
      );
    }
    expect(mutations(api)).toEqual([]);
  });

  test('a plan cannot link the group, by its text id or by the number in it', async () => {
    const text = await plan({ action: 'conciliate', entry: GROUP });
    expect(text.exitCode).toBe(1);
    expect(text.stderr).toContain('transactions[0]');

    const number = await plan({ action: 'conciliate', entry: 4242 });
    expect(number.exitCode).toBe(1);
    expect(number.stderr).toContain('entry 4242 is not a candidate');
    expect(mutations(api)).toEqual([]);
  });

  test('--edit opens it as skip and says which group records it, with --include-duplicates too', async () => {
    api.on('GET /v1/lancamentos/duplicidade', { '2026-10-08': [{ id: 77, valor: -30 }] });

    const result = await cli('run', ['--edit', '--include-duplicates', '--yes', '--json'], { EDITOR: fake.script([null]) });

    expect(result.exitCode).toBe(0);
    expect(fake.seen(1)).toContain(`# aaaa1111: already reconciled in group ${GROUP}\nskip aaaa1111 2026-10-08 -30.00`);
    expect(written()).toEqual([]);
  });
});
