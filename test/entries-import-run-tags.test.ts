import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, TAG_PERSONAL, TAG_WORK } from './fixtures.js';
import { FakeEditor } from './import-edit-harness.js';
import { candidate, CONNECTIONS, mockStatement, SINCE } from './import-harness.js';

// Tags written per row in --plan and --edit (#374). Fictional ids. 201 is Conta Teste (connection account 301);
// category 10 is Alimentação (d). Tags: 501 Trabalho (active), 502 Pessoal (inactive), 503 Viagem (active).
// TX1 links Entry 4242 on its own; TX2 has no Entry and its rule suggests tag 501.
// The web sends the edited row's tags on a new Entry (`v()` copies `E.e`, mdb.js 21015-21040) and the bank
// row's own tags on a link (`g()`, `tags: E.tags`, 21118).

const TX1 = 'aaaa1111-1111-4000-8000-000000000001';
const TX2 = 'bbbb2222-2222-4000-8000-000000000002';
const TAG_TRIP = { id: 503, nome: 'Viagem', status: true, cor: '0000FF' };

let api: MockApi;
let home: TestHome;
let fake: FakeEditor;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/integracao/connections', CONNECTIONS);
  api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/cadastros/tags', [TAG_WORK, TAG_PERSONAL, TAG_TRIP]);
  api.on('GET /v1/lancamentos/duplicidade', {});
  api.on('POST /v1/integracao/transactions/markImported', {});
  api.on('POST /v1/lancamentos/conciliacao', {});
  api.on('POST /v1/lancamentos/importar', {});
  mockStatement(api, [
    { integrationId: TX1, descricao: 'Padaria Ficticia', valor: -12.34, data: '2026-10-07', moeda: 1 },
    { integrationId: TX2, descricao: 'Farmacia Ficticia', valor: -30, data: '2026-10-08', moeda: 1, _ca: { c: { d: { tags: { v: [501] } } } } },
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

function plan(transactions: unknown[]) {
  const path = join(home.dir, 'plan.json');
  writeFileSync(path, JSON.stringify({ transactions }));
  return runCli(['entries', 'import', 'run', '-a', '201', '--since', SINCE, '--plan', path, '--yes'], { home, api });
}

function edit(replacements: (string | null)[]) {
  return runCli(['entries', 'import', 'run', '-a', '201', '--since', SINCE, '--edit', '--yes'], {
    home,
    api,
    extraEnv: { EDITOR: fake.script(replacements) },
  });
}

function imported(): unknown {
  const request = mutations(api).find((item) => item.path === '/v1/lancamentos/importar');
  return (request?.body as { lancamentos: unknown } | undefined)?.lancamentos;
}

/** TX2 as the web's `v()` sends it, reconciled on its bank date, with these tags. */
function importedTx2(tags: number[]) {
  return {
    integrationId: TX2,
    moeda: 1,
    descricao: 'Farmacia Ficticia',
    conta: 201,
    categoria: 10,
    tags,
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

describe('entries import run --plan: tags', () => {
  test('tags by name (any case) and id replace the suggested ones in the importar body, each tag once', async () => {
    const result = await plan([{ id: 'bbbb2222', action: 'import', category: 10, tags: ['viagem', 501, 'Viagem'] }]);

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    expect(imported()).toEqual([importedTx2([503, 501])]);
  });

  test('without tags the rule suggestion goes as before; an empty list clears it', async () => {
    const kept = await plan([{ id: 'bbbb2222', action: 'import', category: 10 }]);
    expect(kept.exitCode).toBe(0);
    expect(imported()).toEqual([importedTx2([501])]);

    api.requests.splice(0);
    const cleared = await plan([{ id: 'bbbb2222', action: 'import', category: 10, tags: [] }]);
    expect(cleared.exitCode).toBe(0);
    expect(imported()).toEqual([importedTx2([])]);
  });

  test('an unknown or inactive tag fails the plan with its name, and nothing is written', async () => {
    const result = await plan([{ id: 'bbbb2222', action: 'import', category: 10, tags: ['Inexistente', 'Pessoal', 999] }]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('bbbb2222: No tag matches "Inexistente". See: mdcli tags list');
    expect(result.stderr).toContain('bbbb2222: The tag "Pessoal" (502) is inactive');
    expect(result.stderr).toContain('bbbb2222: No tag matches "999". See: mdcli tags list');
    expect(mutations(api)).toEqual([]);
  });

  test('tags on conciliate are refused, as the web sends the bank row\'s own tags; a non-list is refused', async () => {
    const linked = await plan([{ id: 'aaaa1111', action: 'conciliate', tags: ['Viagem'] }]);
    expect(linked.exitCode).toBe(1);
    expect(linked.stderr).toContain(
      'aaaa1111: only import takes tags: on a link the web app sends the bank transaction\'s own tags.',
    );

    const typed = await plan([{ id: 'bbbb2222', action: 'import', category: 10, tags: 'Viagem' }]);
    expect(typed.exitCode).toBe(1);
    expect(typed.stderr).toContain('transactions[0]: "tags" must be a list of tag IDs, aliases, or names.');
    expect(mutations(api)).toEqual([]);
  });
});

describe('entries import run --edit: tags lines', () => {
  test('a tags: line under import goes in the importar body; an unknown tag reopens the file', async () => {
    const result = await edit([
      'import bbbb2222 2026-10-08 -30 Alimentação | Farmacia Ficticia\ntags: Viagem, Sumida\n',
      'import bbbb2222 2026-10-08 -30 Alimentação | Farmacia Ficticia\n  tags: Viagem , Trabalho\n',
    ]);

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    expect(fake.seen(1)).toContain(
      '#   tags: <tag>, <tag>   (below import) replaces the suggested tags (ID, alias, or name); empty clears them\n',
    );
    expect(fake.seen(2)).toStartWith('# error: bbbb2222: No tag matches "Sumida". See: mdcli tags list\n');
    expect(imported()).toEqual([importedTx2([503, 501])]);
  });
});
