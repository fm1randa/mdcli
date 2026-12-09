import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHome, localDay, MANUAL_AUTH, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, CHECKING_ACCOUNT } from './fixtures.js';
import { CONNECTIONS, candidate, mockStatement, type CandidateEntry } from './import-harness.js';

// The search window a --plan carries (#406). Fictional ids: 201 is Conta Teste (connection account 301).
// Its last statement date is five days ago, so a run without --since loads the statement from there and
// searches candidates from seven days ago; a listing with an older --since searches further back.
const TX1 = 'aaaa1111-1111-4000-8000-000000000001';
const ENTRY = 701;
const CANDIDATES_PATH = '/v2/lancamentos';
const WRITES = new Set(['POST', 'PUT', 'DELETE']);

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/integracao/connections', CONNECTIONS);
  api.on('GET /v1/cadastros/contas', {
    ...ACCOUNTS_RESPONSE,
    items: ACCOUNTS_RESPONSE.items.map((account) =>
      account.id === CHECKING_ACCOUNT.id ? { ...account, dataUltimoExtrato: localDay(-5) } : account),
  });
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/lancamentos/duplicidade', {});
  // Like the server, the statement starts on the day the CLI asks for and ends today.
  api.on('GET /v1/integracao/account/301/transactions', (request) => ({
    inicio: request.query.get('start') ?? '',
    fim: localDay(0),
    saldo: 0,
    lancamentos: [{ integrationId: TX1, descricao: 'Padaria Ficticia', valor: -12.34, data: localDay(-1), moeda: 1 }],
  }));
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

/** The Entries GET answers only the Entries dated inside the `inicio`..`fim` the CLI asked for. */
function entries(list: CandidateEntry[]) {
  api.on('GET /v2/lancamentos', (request) => {
    const from = request.query.get('inicio') ?? '';
    const to = request.query.get('fim') ?? '';
    const inside = list.filter((entry) => entry.dataPrevista >= from && entry.dataPrevista <= to);
    return { list: inside, meta: { total: inside.length, page: 1, pageSize: 500 } };
  });
}

function entryOn(day: string): CandidateEntry {
  return candidate({ id: ENTRY, dataPrevista: day, valor: -12.34, descricao: 'Padaria' });
}

function planFile(content: unknown): string {
  const path = join(home.dir, 'plan.json');
  writeFileSync(path, JSON.stringify(content));
  return path;
}

const CONCILIATE = { id: 'aaaa1111', action: 'conciliate', entry: ENTRY };

function cli(args: string[]) {
  return runCli(['entries', 'import', ...args, '-a', '201'], { home, api });
}

/** The `inicio` and `fim` of the last candidates GET the CLI sent. */
function candidatesWindow(): { from: string | null; to: string | null } {
  const request = api.requests.filter((item) => item.path === CANDIDATES_PATH).at(-1);
  return { from: request?.query.get('inicio') ?? null, to: request?.query.get('fim') ?? null };
}

function writes(): string[] {
  return api.requests.filter((item) => WRITES.has(item.method)).map((item) => `${item.method} ${item.path}`);
}

function conciliatedEntries(stdout: string): number[] {
  return JSON.parse(stdout).conciliated.map((item: { entryId: number }) => item.entryId);
}

describe('entries import run --plan search window', () => {
  test('the listing finds a candidate the default run window misses; the refusal names that window and the ways out', async () => {
    entries([entryOn(localDay(-12))]);

    const listed = await cli(['list', '--since', localDay(-20), '--json']);
    expect(listed.stderr).toBe('');
    expect(listed.exitCode).toBe(0);
    const document = JSON.parse(listed.stdout);
    expect(document.search).toEqual({ from: localDay(-22), to: localDay(2) });
    expect(document.transactions[0].candidates.map((item: { id: number }) => item.id)).toEqual([ENTRY]);

    const minimal = await cli(['run', '--plan', planFile({ transactions: [CONCILIATE] }), '--dry-run', '--json']);
    expect(minimal.exitCode).toBe(1);
    expect(candidatesWindow()).toEqual({ from: localDay(-7), to: localDay(2) });
    const refusal: string = JSON.parse(minimal.stderr).error;
    expect(refusal).toContain(`entry ${ENTRY} is not a candidate (it has no candidates).`);
    expect(refusal).toContain(`This run searched candidates from ${localDay(-7)} to ${localDay(2)}.`);
    expect(refusal).toContain('--since');
    expect(refusal).toContain('--search-from/--search-to');
    expect(refusal).toContain('"entries import list --json" as --plan');

    document.transactions[0] = { ...document.transactions[0], ...CONCILIATE };
    const fromList = await cli(['run', '--plan', planFile(document), '--dry-run', '--json']);
    expect(fromList.stderr).toBe('');
    expect(fromList.exitCode).toBe(0);
    expect(conciliatedEntries(fromList.stdout)).toEqual([ENTRY]);

    const widened = await cli([
      'run', '--plan', planFile({ transactions: [CONCILIATE] }),
      '--search-from', localDay(-15), '--search-to', localDay(0), '--dry-run', '--json',
    ]);
    expect(widened.stderr).toBe('');
    expect(widened.exitCode).toBe(0);
    expect(conciliatedEntries(widened.stdout)).toEqual([ENTRY]);
    expect(writes()).toEqual([]);
  });

  test('the run searches candidates in the plan\'s search window', async () => {
    entries([entryOn(localDay(-12))]);
    const search = { from: localDay(-14), to: localDay(-10) };

    const result = await cli(['run', '--plan', planFile({ search, transactions: [CONCILIATE] }), '--dry-run', '--json']);

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    expect(candidatesWindow()).toEqual(search);
    expect(conciliatedEntries(result.stdout)).toEqual([ENTRY]);
    expect(writes()).toEqual([]);
  });

  test('a one-day plan search, from and to the same day, is a window', async () => {
    entries([entryOn(localDay(-12))]);
    const search = { from: localDay(-12), to: localDay(-12) };

    const result = await cli(['run', '--plan', planFile({ search, transactions: [CONCILIATE] }), '--dry-run', '--json']);

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    expect(candidatesWindow()).toEqual(search);
    expect(conciliatedEntries(result.stdout)).toEqual([ENTRY]);
  });

  test('a plan search with a null side is read, and the refusal names the side the run had', async () => {
    // A statement without an end leaves the run no default window, so only the plan's side is set.
    api.on('GET /v1/integracao/account/301/transactions', (request) => ({
      inicio: request.query.get('start') ?? '',
      saldo: 0,
      lancamentos: [{ integrationId: TX1, descricao: 'Padaria Ficticia', valor: -12.34, data: localDay(-1), moeda: 1 }],
    }));
    entries([entryOn(localDay(-12))]);

    const result = await cli(['run', '--plan', planFile({ search: { from: localDay(-14), to: null }, transactions: [CONCILIATE] }), '--dry-run', '--json']);

    expect(result.exitCode).toBe(1);
    const refusal: string = JSON.parse(result.stderr).error;
    expect(refusal).toContain(`entry ${ENTRY} is not a candidate`);
    expect(refusal).toContain(`This run searched candidates from ${localDay(-14)} to ?.`);
    expect(writes()).toEqual([]);
  });

  test('--search-from and --search-to override the plan\'s search, each its own side', async () => {
    entries([entryOn(localDay(-12))]);
    const search = { from: localDay(-30), to: localDay(-25) };

    const both = await cli([
      'run', '--plan', planFile({ search, transactions: [CONCILIATE] }),
      '--search-from', localDay(-13), '--search-to', localDay(-11), '--dry-run', '--json',
    ]);
    expect(both.stderr).toBe('');
    expect(both.exitCode).toBe(0);
    expect(candidatesWindow()).toEqual({ from: localDay(-13), to: localDay(-11) });
    expect(conciliatedEntries(both.stdout)).toEqual([ENTRY]);

    const oneSide = await cli([
      'run', '--plan', planFile({ search, transactions: [{ id: 'aaaa1111', action: 'skip' }] }),
      '--search-to', localDay(-20), '--dry-run', '--json',
    ]);
    expect(oneSide.stderr).toBe('');
    expect(oneSide.exitCode).toBe(0);
    expect(candidatesWindow()).toEqual({ from: localDay(-30), to: localDay(-20) });
    expect(writes()).toEqual([]);
  });

  test.each([
    ['a string', 'last week', '"search" must be an object'],
    ['an invalid day', { from: '2026-02-31', to: null }, '"search" must be an object'],
    ['an unknown key', { start: localDay(-10) }, '"search" must be an object'],
    ['a start after the end', { from: localDay(-5), to: localDay(-10) }, `Search start ${localDay(-5)} is after search end ${localDay(-10)}.`],
  ])('a plan whose search is %s fails before any request', async (_name, search, message) => {
    // Without the refusal the run would write: the entry is a candidate of the default window.
    entries([entryOn(localDay(-3))]);
    api.on('POST /v1/integracao/transactions/markImported', {});
    api.on('POST /v1/lancamentos/conciliacao', {});

    const result = await cli(['run', '--plan', planFile({ search, transactions: [CONCILIATE] }), '--yes']);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain(message);
    expect(api.requests).toHaveLength(0);
  });

  test('on a card, which has no date window, the refusal says so; a plan search on a card is still refused', async () => {
    // Cartão Teste is 202, its next due date 2026-01-16; connection account 302 links it.
    api.on('GET /v1/integracao/connections', [{ id: 501, status: 'UPDATED', accounts: [{ id: 302, type: 'CONTA CORRENTE', conta: 202 }] }]);
    mockStatement(api, [{ integrationId: TX1, descricao: 'Compra no cartao', valor: -12.34, data: localDay(-1), moeda: 1 }], { connectionAccount: 302 });
    api.on('GET /v1/cartoes/202/fatura/2026-01-16', {
      lancamentos: [{ id: 777, descricao: 'Compra Ficticia', valor: -12.34, data: localDay(-1), dataPrevista: '2026-01-16', dataCompetencia: localDay(-1), categoria: 10 }],
      vencimento: '2026-01-16',
      fechamento: '2026-01-08',
      valor: -12.34,
    });
    const card = (plan: unknown, ...flags: string[]) =>
      runCli(['entries', 'import', 'run', '-a', '202', '--since', localDay(-10), '--plan', planFile(plan), ...flags, '--dry-run', '--json'], { home, api });

    const refused = await card({ transactions: [CONCILIATE] });
    expect(refused.exitCode).toBe(1);
    const refusal: string = JSON.parse(refused.stderr).error;
    expect(refusal).toContain(`entry ${ENTRY} is not a candidate (candidates: 777).`);
    expect(refusal).toContain('This run had no date search window (on a card, candidates come from the invoice).');
    expect(refusal).not.toContain('This run searched candidates from');

    // The card's own listing writes `search: { from: null, to: null }`; its plan reads the same.
    const listed = await card({ search: { from: null, to: null }, transactions: [CONCILIATE] });
    expect(listed.exitCode).toBe(1);
    expect(JSON.parse(listed.stderr).error).toContain(`entry ${ENTRY} is not a candidate (candidates: 777).`);

    // A window from the plan names the plan's `search`; one from a flag names the flags, which win over the plan.
    const windowed = await card({ search: { from: localDay(-14), to: localDay(-10) }, transactions: [CONCILIATE] });
    expect(windowed.exitCode).toBe(1);
    expect(JSON.parse(windowed.stderr).error).toBe(
      'A credit card takes no search window: candidates come from the card invoice. The plan\'s "search" has dates; set "from" and "to" to null or remove "search".',
    );
    const flagged = await card({ search: { from: localDay(-14), to: localDay(-10) }, transactions: [CONCILIATE] }, '--search-to', localDay(-9));
    expect(flagged.exitCode).toBe(1);
    expect(JSON.parse(flagged.stderr).error).toBe(
      'A credit card takes no search window: candidates come from the card invoice. Remove --search-from and --search-to.',
    );
    expect(writes()).toEqual([]);
  });
});
