import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE } from './fixtures.js';
import { FakeEditor } from './import-edit-harness.js';
import { candidate, CONNECTIONS, mockStatement, SINCE } from './import-harness.js';

// Notes (`observacoes`) written per row in --plan and --edit (#374). Fictional ids. 201 is Conta Teste
// (connection account 301); category 10 is Alimentação (d). TX1 links Entry 4242 on its own; TX2 has no Entry.
// The web sends the edited row's notes on a new Entry (`v()` copies `E.e`, mdb.js 21015-21040) and, on a
// linked item, only with "Salvar descrição original como Observações" on (`p.obs && E.e.observacoes`, 21121-21124).

const TX1 = 'aaaa1111-1111-4000-8000-000000000001';
const TX2 = 'bbbb2222-2222-4000-8000-000000000002';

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
  mockStatement(api, [
    { integrationId: TX1, descricao: 'Padaria Ficticia', valor: -12.34, data: '2026-10-07', moeda: 1 },
    { integrationId: TX2, descricao: 'Farmacia Ficticia', valor: -30, data: '2026-10-08', moeda: 1 },
  ]);
  api.on('GET /v2/lancamentos', {
    list: [candidate({ id: 4242, descricao: 'Padaria', valor: -12.34, dataPrevista: '2026-10-07' })],
    meta: { total: 1, page: 1, pageSize: 500 },
  });
  home = createHome(MANUAL_AUTH);
  fake = new FakeEditor();
});

afterEach(() => {
  api.stop();
  home.cleanup();
  fake.cleanup();
});

/** The logged-in session state with these web preferences and account settings. */
function session(mdweb: Record<string, unknown>, conta: Record<string, unknown> = {}) {
  api.on('GET /v1/frontend/sessao', { branch: 'app', payload: { ngInit: { usuario: { config: { mdweb }, conta: { config: conta } } } } });
}

function plan(transactions: unknown[], args: string[] = []) {
  const path = join(home.dir, 'plan.json');
  writeFileSync(path, JSON.stringify({ transactions }));
  return runCli(['entries', 'import', 'run', '-a', '201', '--since', SINCE, '--plan', path, '--yes', ...args], { home, api });
}

function edit(replacements: (string | null)[], args: string[] = []) {
  return runCli(['entries', 'import', 'run', '-a', '201', '--since', SINCE, '--edit', '--yes', ...args], {
    home,
    api,
    extraEnv: { EDITOR: fake.script(replacements) },
  });
}

function sent(path: string): unknown {
  const request = mutations(api).find((item) => item.path === path);
  return (request?.body as { lancamentos: unknown } | undefined)?.lancamentos;
}

/** TX2 as the web's `v()` sends it, reconciled on its bank date, with these notes. */
function importedTx2(observacoes: string) {
  return {
    integrationId: TX2,
    observacoes,
    moeda: 1,
    descricao: 'Farmacia Ficticia',
    conta: 201,
    categoria: 10,
    tags: [],
    tipo: 'd',
    confirmado: true,
    conciliado: true,
    dataCompetencia: '2026-10-08',
    valorPrevisto: -30,
    dataPrevista: '2026-10-08',
    dataEfetiva: '2026-10-08',
    valorEfetivo: -30,
  };
}

/** TX1 linked to Entry 4242 as the web's `g()` sends it: the bank row's own fields. */
function linkedTx1(observacoes?: string) {
  return {
    data: '2026-10-07',
    valor: -12.34,
    descricao: 'Padaria Ficticia',
    ...(observacoes === undefined ? {} : { observacoes }),
    ids: [4242],
  };
}

describe('entries import run --plan: notes', () => {
  test('notes on import and conciliate go in the bodies as observacoes', async () => {
    const result = await plan([
      { id: 'aaaa1111', action: 'conciliate', entry: 4242, notes: 'Nota da conciliação' },
      { id: 'bbbb2222', action: 'import', category: 10, notes: 'Nota escrita' },
    ], ['--notes-from-description']);

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    expect(sent('/v1/lancamentos/conciliacao')).toEqual([linkedTx1('Nota da conciliação')]);
    expect(sent('/v1/lancamentos/importar')).toEqual([importedTx2('Nota escrita')]);
  });

  test('written notes replace the bank description the setting copies; empty notes clear it', async () => {
    session({ importArq: { r: true, obs: true } }, { observacoes: true });

    const result = await plan([
      { id: 'aaaa1111', action: 'conciliate', notes: '' },
      { id: 'bbbb2222', action: 'import', category: 10, notes: '' },
    ]);

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    expect(sent('/v1/lancamentos/conciliacao')).toEqual([linkedTx1()]);
    expect(sent('/v1/lancamentos/importar')).toEqual([importedTx2('')]);
  });

  test('notes on conciliate with the setting off are refused, as the web would drop them, and nothing is written', async () => {
    const result = await plan([{ id: 'aaaa1111', action: 'conciliate', notes: 'Nota' }]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(
      'aaaa1111: the web app sends a linked entry\'s notes only with "Salvar descrição original como Observações" on: '
      + 'turn the preference on or pass --notes-from-description.',
    );
    expect(mutations(api)).toEqual([]);
  });

  test('notes on skip or reject, and notes that are not text, are refused', async () => {
    const actions = await plan([
      { id: 'aaaa1111', action: 'skip', notes: 'Nota' },
      { id: 'bbbb2222', action: 'reject', notes: 'Nota' },
    ]);
    expect(actions.exitCode).toBe(1);
    expect(actions.stderr).toContain('aaaa1111: only import and conciliate take notes.');
    expect(actions.stderr).toContain('bbbb2222: only import and conciliate take notes.');

    const typed = await plan([{ id: 'bbbb2222', action: 'import', category: 10, notes: 5 }]);
    expect(typed.exitCode).toBe(1);
    expect(typed.stderr).toContain('transactions[0]: "notes" must be text.');
    expect(mutations(api)).toEqual([]);
  });
});

describe('entries import run --edit: notes lines', () => {
  test('a notes: line under import and under conciliate goes in the bodies as observacoes', async () => {
    const result = await edit([
      'conciliate aaaa1111 4242 2026-10-07 -12.34 |\n'
      + '  notes: Nota da conciliação\n'
      + 'import bbbb2222 2026-10-08 -30 Alimentação | Farmacia Ficticia\n'
      + 'notes:   Nota escrita  \n',
    ], ['--notes-from-description']);

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    expect(fake.seen(1)).toContain('#   notes: <text>   (below import or conciliate) replaces the row\'s notes; empty clears them\n');
    expect(sent('/v1/lancamentos/conciliacao')).toEqual([linkedTx1('Nota da conciliação')]);
    expect(sent('/v1/lancamentos/importar')).toEqual([importedTx2('Nota escrita')]);
  });

  test('a notes: line with no command line above, or a second one, reopens the file with the error', async () => {
    const result = await edit([
      'notes: Solta\nimport bbbb2222 2026-10-08 -30 Alimentação | Farmacia Ficticia\nnotes: Um\nnotes: Dois\n',
      'import bbbb2222 2026-10-08 -30 Alimentação | Farmacia Ficticia\nnotes: Dois\n',
    ]);

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    expect(fake.seen(2)).toStartWith(
      '# error: Line 1: "notes:" goes below an import or conciliate line.\n'
      + '# error: bbbb2222: has more than one "notes:" line.\n',
    );
    expect(sent('/v1/lancamentos/importar')).toEqual([importedTx2('Dois')]);
  });
});
