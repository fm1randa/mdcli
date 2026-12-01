import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE } from './fixtures.js';
import { candidate, CONNECTIONS, mockStatement, SINCE, type BankTransaction } from './import-harness.js';

// Fictional ids. 201 is Conta Teste (connection account 301); category 10 is Alimentação (d), 11 another expense.
// The web keeps the import settings in the user's preferences (usuario.config.mdweb, mdb.js 49687-49701):
// v2_conciliacao {c, ia} (21529: c 1 never, 2 same date, 3 up to ±1 day, 4 up to ±2 days; ia the AI),
// importArq {r, obs} (21277, 20934: r the learned rules, obs "Salvar descrição original como Observações").
// The account's "Observações" field (usuario.conta.config.observacoes) gates the copy (22146-22149).

const SAME = 'aaaa1111-1111-4000-8000-000000000001';
const ONE = 'bbbb2222-2222-4000-8000-000000000002';
const TWO = 'cccc3333-3333-4000-8000-000000000003';

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/integracao/connections', CONNECTIONS);
  api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/lancamentos/duplicidade', {});
  api.on('POST /v1/smartmatch/ai', [10]);
  api.on('POST /v1/integracao/transactions/markImported', {});
  api.on('POST /v1/lancamentos/conciliacao', {});
  api.on('POST /v1/lancamentos/importar', {});
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

/** The logged-in session state with these web preferences and account settings. */
function session(mdweb: Record<string, unknown>, conta: Record<string, unknown> = {}) {
  api.on('GET /v1/frontend/sessao', { branch: 'app', payload: { ngInit: { usuario: { config: { mdweb }, conta: { config: conta } } } } });
}

/** Three Bank Transactions whose Entries sit 0, 1 and 2 days away. */
function threeDistances() {
  mockStatement(api, [
    { integrationId: SAME, descricao: 'Mesmo Dia', valor: -10, data: '2026-10-05', moeda: 1 },
    { integrationId: ONE, descricao: 'Um Dia', valor: -11, data: '2026-10-06', moeda: 1 },
    { integrationId: TWO, descricao: 'Dois Dias', valor: -12, data: '2026-10-07', moeda: 1 },
  ]);
  api.on('GET /v2/lancamentos', {
    list: [
      candidate({ id: 7001, descricao: 'E0', valor: -10, dataPrevista: '2026-10-05' }),
      candidate({ id: 7002, descricao: 'E1', valor: -11, dataPrevista: '2026-10-07' }),
      candidate({ id: 7003, descricao: 'E2', valor: -12, dataPrevista: '2026-10-09' }),
    ],
    meta: { total: 3, page: 1, pageSize: 500 },
  });
}

async function linkedEntries(args: string[] = []): Promise<unknown[]> {
  const result = await runCli(['entries', 'import', 'list', '-a', '201', '--since', SINCE, '--json', ...args], { home, api });
  expect(result.exitCode).toBe(0);
  return JSON.parse(result.stdout).transactions.map((row: { entry: unknown }) => row.entry);
}

describe('automatic linking mode (v2_conciliacao.c)', () => {
  test('1 links nothing', async () => {
    session({ v2_conciliacao: { c: 1, ia: 1 } });
    threeDistances();
    expect(await linkedEntries()).toEqual([null, null, null]);
  });

  test('2 links only on the same date', async () => {
    session({ v2_conciliacao: { c: 2, ia: 1 } });
    threeDistances();
    expect(await linkedEntries()).toEqual([7001, null, null]);
  });

  test('3 links up to one day apart', async () => {
    session({ v2_conciliacao: { c: 3, ia: 1 } });
    threeDistances();
    expect(await linkedEntries()).toEqual([7001, 7002, null]);
  });

  test('4 links up to two days apart', async () => {
    session({ v2_conciliacao: { c: 4, ia: 1 } });
    threeDistances();
    expect(await linkedEntries()).toEqual([7001, 7002, 7003]);
  });

  test('--auto-link same-day overrides the saved preference for this run', async () => {
    session({ v2_conciliacao: { c: 4, ia: 1 } });
    threeDistances();
    expect(await linkedEntries(['--auto-link', 'same-day'])).toEqual([7001, null, null]);
  });

  test('an unknown --auto-link fails before any request', async () => {
    session({});
    const result = await runCli(['entries', 'import', 'list', '-a', '201', '--auto-link', 'sometimes'], { home, api });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Invalid --auto-link: "sometimes". Use one of: never, same-day, 1-day, 2-days.');
    expect(api.requests).toHaveLength(0);
  });
});

/** A row the rule classifies (category 11, description, tag 5) and one only the AI can classify. */
function ruleAndAiRows() {
  const ruled: BankTransaction = {
    integrationId: SAME,
    descricao: 'Mercado Banco',
    valor: -20,
    data: '2026-10-05',
    moeda: 1,
    _ca: { c: { d: { categoria: { v: '11' }, descricao: { v: 'Mercado da regra' }, tags: { v: [5] } } } },
  };
  const unruled: BankTransaction = {
    integrationId: ONE,
    descricao: 'Padaria Banco',
    valor: -7,
    data: '2026-10-06',
    moeda: 1,
    _ca: { ait: { d: ['d', 'tok-padaria'] } },
  };
  mockStatement(api, [ruled, unruled]);
  api.on('GET /v2/lancamentos', { list: [], meta: { total: 0, page: 1, pageSize: 500 } });
}

async function listed(args: string[] = []) {
  const result = await runCli(['entries', 'import', 'list', '-a', '201', '--since', SINCE, '--json', ...args], { home, api });
  expect(result.exitCode).toBe(0);
  const document = JSON.parse(result.stdout);
  const rows = document.transactions.map((row: Record<string, unknown>) => ({
    category: row.category,
    description: row.description,
    suggestedTagIds: row.suggestedTagIds,
  }));
  const aiCalls = api.requests.filter((request) => request.path === '/v1/smartmatch/ai').length;
  return { ai: document.ai, rows, aiCalls };
}

describe('learned rules and AI (importArq.r, v2_conciliacao.ia)', () => {
  test('rules off: no rule category, description or tags, and no AI request', async () => {
    session({ importArq: { r: false }, v2_conciliacao: { c: 4, ia: 1 } });
    ruleAndAiRows();
    expect(await listed()).toEqual({
      ai: 'disabled',
      rows: [
        { category: null, description: 'Mercado Banco', suggestedTagIds: [] },
        { category: null, description: 'Padaria Banco', suggestedTagIds: [] },
      ],
      aiCalls: 0,
    });
  });

  test('AI off: the rule still classifies, and the AI is not asked', async () => {
    session({ importArq: { r: true }, v2_conciliacao: { c: 4, ia: 0 } });
    ruleAndAiRows();
    expect(await listed()).toEqual({
      ai: 'disabled',
      rows: [
        { category: '11', description: 'Mercado da regra', suggestedTagIds: [5] },
        { category: null, description: 'Padaria Banco', suggestedTagIds: [] },
      ],
      aiCalls: 0,
    });
  });

  test('--ai and --rules turn both back on for this run', async () => {
    session({ importArq: { r: false }, v2_conciliacao: { c: 4, ia: 0 } });
    ruleAndAiRows();
    expect(await listed(['--rules', '--ai'])).toEqual({
      ai: 'ok',
      rows: [
        { category: '11', description: 'Mercado da regra', suggestedTagIds: [5] },
        { category: '10', description: 'Padaria Banco', suggestedTagIds: [] },
      ],
      aiCalls: 1,
    });
  });

  test('rules off: run --ids imports the bank description without the rule tags', async () => {
    session({ importArq: { r: false } });
    ruleAndAiRows();
    const result = await runCli(['entries', 'import', 'run', '-a', '201', '--since', SINCE, '--ids', 'aaaa1111', '-c', '10', '--yes'], { home, api });
    expect(result.exitCode).toBe(0);
    const [post] = mutations(api).filter((request) => request.path === '/v1/lancamentos/importar');
    expect((post.body as { lancamentos: unknown[] }).lancamentos).toMatchObject([{ descricao: 'Mercado Banco', tags: [] }]);
  });
});

/** TX SAME links Entry 4242 on its own; TX ONE has no Entry and is imported. */
function linkedAndImported() {
  mockStatement(api, [
    { integrationId: SAME, descricao: 'Padaria Ficticia', valor: -12.34, data: '2026-10-07', moeda: 1 },
    { integrationId: ONE, descricao: 'Farmacia Ficticia', valor: -30, data: '2026-10-08', moeda: 1 },
  ]);
  api.on('GET /v2/lancamentos', {
    list: [candidate({ id: 4242, descricao: 'Padaria', valor: -12.34, dataPrevista: '2026-10-07', categoria: 11 })],
    meta: { total: 1, page: 1, pageSize: 500 },
  });
}

async function committed(args: string[] = []) {
  const result = await runCli(
    ['entries', 'import', 'run', '-a', '201', '--since', SINCE, '--ids', 'aaaa1111,bbbb2222', '-c', '10', '--yes', '--json', ...args],
    { home, api },
  );
  expect(result.exitCode).toBe(0);
  const body = (path: string) => mutations(api).find((request) => request.path === path)?.body as Record<string, unknown>;
  const conciliation = body('/v1/lancamentos/conciliacao');
  const imported = body('/v1/lancamentos/importar');
  return {
    settings: JSON.parse(result.stdout).settings,
    considerarObservacoes: conciliation.considerarObservacoes,
    linked: (conciliation.lancamentos as Record<string, unknown>[]).map((item) => item.observacoes ?? null),
    imported: (imported.lancamentos as Record<string, unknown>[]).map((item) => item.observacoes ?? null),
  };
}

describe('Salvar descrição original como Observações (importArq.obs)', () => {
  test('on, with the Observações field: considerarObservacoes and the bank description as observacoes', async () => {
    session({ importArq: { r: true, obs: true } }, { observacoes: true });
    linkedAndImported();
    expect(await committed()).toMatchObject({
      considerarObservacoes: true,
      linked: ['Padaria Ficticia'],
      imported: ['Farmacia Ficticia'],
    });
  });

  test('on, without the Observações field: considerarObservacoes only, as the web copies nothing', async () => {
    session({ importArq: { r: true, obs: true } }, { observacoes: false });
    linkedAndImported();
    expect(await committed()).toMatchObject({ considerarObservacoes: true, linked: [null], imported: [null] });
  });

  test('--no-notes-from-description turns it off for this run', async () => {
    session({ importArq: { r: true, obs: true } }, { observacoes: true });
    linkedAndImported();
    expect(await committed(['--no-notes-from-description'])).toMatchObject({
      considerarObservacoes: false,
      linked: [null],
      imported: [null],
      settings: { notes: { value: false, source: 'flag' } },
    });
  });
});

describe('the run reports each setting and its source', () => {
  test('--dry-run --json: saved, flagged and default values', async () => {
    session({ v2_conciliacao: { c: 3 }, importArq: { obs: true } });
    linkedAndImported();
    const result = await runCli(
      ['entries', 'import', 'run', '-a', '201', '--since', SINCE, '--ids', 'aaaa1111', '-c', '10', '--dry-run', '--json', '--no-ai'],
      { home, api },
    );
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).settings).toEqual({
      autoLink: { value: '1-day', source: 'preferences' },
      rules: { value: true, source: 'default' },
      ai: { value: false, source: 'flag' },
      notes: { value: true, source: 'preferences' },
    });
    expect(mutations(api)).toHaveLength(0);
  });

  test('--dry-run text: one line per setting', async () => {
    session({ v2_conciliacao: { c: 2 }, importArq: { r: false } });
    linkedAndImported();
    const result = await runCli(['entries', 'import', 'run', '-a', '201', '--since', SINCE, '--ids', 'aaaa1111', '-c', '10', '--dry-run'], {
      home,
      api,
    });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Automatic linking: same date (your web preference).');
    expect(result.stdout).toContain('Learned rules off (your web preference): no rule category, description, tags or transfer.');
    expect(result.stdout).toContain('AI suggestion on (web default), but not used: the web only asks the AI with the learned rules on.');
    expect(result.stdout).toContain('Save original description as notes off (web default).');
  });
});
