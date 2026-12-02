import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE } from './fixtures.js';
import { FakeEditor } from './import-edit-harness.js';
import { candidate, CONNECTIONS, mockStatement, SINCE } from './import-harness.js';

// One Bank Transaction linked to several Entries (#374), the web's `agrupar`: it groups only when the
// values add up to the bank value (`nt`, mdb.js 22085-22089) and sends each Entry's own fields (`g()`,
// 21125-21139). Fictional ids. 201 is Conta Teste (connection account 301). TX1 is -30 on 2026-10-08;
// Entries 4242 (-10) and 4243 (-20) add up to it, 4244 (-5) does not, and none has the bank value alone.

const TX1 = 'aaaa1111-1111-4000-8000-000000000001';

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
  mockStatement(api, [{ integrationId: TX1, descricao: 'Mercado Ficticio', valor: -30, data: '2026-10-08', moeda: 1 }]);
  api.on('GET /v2/lancamentos', {
    list: [
      candidate({ id: 4242, descricao: 'Mercado parte 1', valor: -10, dataPrevista: '2026-10-07', categoria: 10, contato: 7, tags: [501] }),
      candidate({ id: 4243, descricao: 'Mercado parte 2', valor: -20, dataPrevista: '2026-10-08', categoria: 11, dataCompetencia: '2026-10-08' }),
      candidate({ id: 4244, descricao: 'Outro', valor: -5, dataPrevista: '2026-10-08' }),
    ],
    meta: { total: 3, page: 1, pageSize: 500 },
  });
  home = createHome(MANUAL_AUTH);
  fake = new FakeEditor();
});

afterEach(() => {
  api.stop();
  home.cleanup();
  fake.cleanup();
});

function plan(transactions: unknown[], args: string[] = ['--yes']) {
  const path = join(home.dir, 'plan.json');
  writeFileSync(path, JSON.stringify({ transactions }));
  return runCli(['entries', 'import', 'run', '-a', '201', '--since', SINCE, '--plan', path, ...args], { home, api });
}

function linked(): unknown {
  const request = mutations(api).find((item) => item.path === '/v1/lancamentos/conciliacao');
  return (request?.body as { lancamentos: unknown } | undefined)?.lancamentos;
}

/** TX1 linked to 4242 and 4243 as the web's `g()` sends it: the bank row's fields, then `agrupar`. */
const GROUPED = [
  {
    data: '2026-10-08',
    valor: -30,
    descricao: 'Mercado Ficticio',
    agrupar: [
      { id: 4242, valor: -10, descricao: 'Mercado parte 1', categoria: 10, contato: 7, tags: [501] },
      { id: 4243, dataCompetencia: '2026-10-08', valor: -20, descricao: 'Mercado parte 2', categoria: 11 },
    ],
  },
];

describe('entries import run --plan: conciliate with several entries', () => {
  test('"entries" whose values add up to the bank value go as agrupar, not ids', async () => {
    const result = await plan([{ id: 'aaaa1111', action: 'conciliate', entries: [4242, 4243] }], ['--yes', '--json']);

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    expect(linked()).toEqual(GROUPED);
    expect(JSON.parse(result.stdout).conciliated).toEqual([
      expect.objectContaining({ prefix: 'aaaa1111', entryId: 4242, group: [4242, 4243], before: { value: -30, description: null } }),
    ]);
  });

  test('entries that do not add up to the bank value are refused, and nothing is written', async () => {
    const result = await plan([{ id: 'aaaa1111', action: 'conciliate', entries: [4242, 4244] }]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(
      'aaaa1111: the entries add up to -15.00 and the bank value is -30.00: the web app groups only when they add up to the bank value.',
    );
    expect(mutations(api)).toEqual([]);
  });

  test('an entry outside the search window, one id, or entry with entries are refused', async () => {
    const outside = await plan([{ id: 'aaaa1111', action: 'conciliate', entries: [4242, 9999] }]);
    expect(outside.exitCode).toBe(1);
    expect(outside.stderr).toContain(
      'aaaa1111: entry 9999 is outside the conciliation search window (widen it with --search-from/--search-to).',
    );

    const single = await plan([{ id: 'aaaa1111', action: 'conciliate', entries: [4242] }]);
    expect(single.exitCode).toBe(1);
    expect(single.stderr).toContain('transactions[0]: "entries" must be a list of 2 or more distinct entry IDs.');

    const skipped = await plan([{ id: 'aaaa1111', action: 'skip', entries: [4242, 4243] }]);
    expect(skipped.exitCode).toBe(1);
    expect(skipped.stderr).toContain('transactions[0]: "entries" only applies to conciliate.');

    const both = await plan([{ id: 'aaaa1111', action: 'conciliate', entry: 4242, entries: [4242, 4243] }]);
    expect(both.exitCode).toBe(1);
    expect(both.stderr).toContain('transactions[0]: use "entry" (one entry) or "entries" (several), not both.');
    expect(mutations(api)).toEqual([]);
  });
});

describe('entries import run: an entry of a group belongs to one row', () => {
  test('another row that links an entry of the group is refused, as the web moves it', async () => {
    mockStatement(api, [
      { integrationId: TX1, descricao: 'Mercado Ficticio', valor: -30, data: '2026-10-08', moeda: 1 },
      { integrationId: 'bbbb2222-2222-4000-8000-000000000002', descricao: 'Mercado Parte', valor: -10, data: '2026-10-07', moeda: 1 },
    ]);

    const result = await plan([
      { id: 'aaaa1111', action: 'conciliate', entries: [4242, 4243] },
      { id: 'bbbb2222', action: 'conciliate', entry: 4242 },
    ]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('bbbb2222: entry 4242 is already linked to aaaa1111.');
    expect(mutations(api)).toEqual([]);
  });

  test('a group that names an entry another row already links is refused, whatever the row order', async () => {
    mockStatement(api, [
      { integrationId: 'bbbb2222-2222-4000-8000-000000000002', descricao: 'Mercado Parte', valor: -10, data: '2026-10-07', moeda: 1 },
      { integrationId: TX1, descricao: 'Mercado Ficticio', valor: -30, data: '2026-10-08', moeda: 1 },
    ]);

    const result = await plan([
      { id: 'bbbb2222', action: 'conciliate', entry: 4242 },
      { id: 'aaaa1111', action: 'conciliate', entries: [4242, 4243] },
    ]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('aaaa1111: entry 4242 is already linked to bbbb2222.');
    expect(mutations(api)).toEqual([]);
  });
});

describe('entries import run --edit: conciliate with several entries', () => {
  test('conciliate <prefix> <id>,<id> goes as agrupar', async () => {
    const result = await runCli(['entries', 'import', 'run', '-a', '201', '--since', SINCE, '--edit', '--yes'], {
      home,
      api,
      extraEnv: { EDITOR: fake.script(['conciliate aaaa1111 4242,4243 2026-10-08 -30 | Mercado Ficticio\n']) },
    });

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    expect(fake.seen(1)).toContain('#   conciliate <prefix> [<entryId>[,<entryId>...]] <date> <value> <category> | <description>');
    expect(linked()).toEqual(GROUPED);
  });

  test('the same entry twice in one line is refused, even when twice its value is the bank value', async () => {
    // 4245 (-15) twice adds up to TX1 (-30): only the repeated-entry refusal stops the write.
    api.on('GET /v2/lancamentos', {
      list: [candidate({ id: 4245, descricao: 'Metade', valor: -15, dataPrevista: '2026-10-08' })],
      meta: { total: 1, page: 1, pageSize: 500 },
    });
    const line = 'conciliate aaaa1111 4245,4245 2026-10-08 -30 | Mercado Ficticio\n';

    const result = await runCli(['entries', 'import', 'run', '-a', '201', '--since', SINCE, '--edit', '--yes'], {
      home,
      api,
      extraEnv: { EDITOR: fake.script([line, null]) },
    });

    expect(result.exitCode).toBe(1);
    expect(fake.seen(2)).toStartWith('# error: aaaa1111: the same entry appears twice.\n');
    expect(result.stderr).toContain('aaaa1111: the same entry appears twice.');
    expect(mutations(api)).toEqual([]);
  });
});
