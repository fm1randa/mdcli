import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mutations, runCli, type MockApi, type TestHome } from './helpers.js';
import { CARD_PURCHASE, CONFIRMED_ENTRY, FIXED_OCCURRENCE, putBody as sentPut, startUpdateAccountApi, TRANSFER_DESTINATION_HALF } from './update-account-harness.js';
import { serveEntry } from './entry-routes.js';
import type { Entry } from '../src/types/index.js';

// #452: the web form's Conciliado toggle turned off (mdb.js, k()). Off a card
// Confirmado stays on with the effective date and value; on a card both are
// one bit, saved without an effective date (ut, It).

const RECONCILED = {
  ...CONFIRMED_ENTRY,
  id: 91,
  status: 'conciliado',
  conciliado: true,
} satisfies Entry;

const RECONCILED_OCCURRENCE = {
  ...FIXED_OCCURRENCE,
  id: 92,
  data: '2026-01-10',
  dataPrevista: '2026-01-10',
  dataEfetiva: '2026-01-11',
  valorEfetivo: -45,
  status: 'conciliado',
  conciliado: true,
} satisfies Entry;

const RECONCILED_PURCHASE = {
  ...CARD_PURCHASE,
  id: 93,
  valorPrevisto: -79,
  valorEfetivo: -80,
  dataEfetiva: '2026-01-05',
  status: 'conciliado',
  conciliado: true,
} satisfies Entry;

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  ({ api, home } = startUpdateAccountApi());
  for (const entry of [RECONCILED, RECONCILED_OCCURRENCE, RECONCILED_PURCHASE]) serveEntry(api, entry);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

const putBody = (): Record<string, unknown> => sentPut(api);
const unreconcile = (id: number, ...args: string[]) =>
  runCli(['entries', 'update', String(id), '--unreconcile', ...args], { home, api });

describe('entries update --unreconcile', () => {
  test('a reconciled entry goes back to confirmed and keeps its effective date and value', async () => {
    const result = await unreconcile(91);

    expect(result.exitCode).toBe(0);
    expect(putBody()).toMatchObject({
      status: { confirmado: true, conciliado: false },
      conciliado: false,
      dataPrevista: '2026-01-04',
      dataEfetiva: '2026-01-05',
      valorEfetivo: -12.5,
    });
    expect(putBody()).not.toHaveProperty('todos');
    expect(result.stdout).toContain('Status: Confirmed');
  });

  // Either field says the entry is reconciled: conciliado is what the web's
  // toggle reads, and it is optional on the entry the API answers.
  test.each([
    ['status', { status: 'conciliado', conciliado: undefined }],
    ['conciliado', { status: 'confirmado', conciliado: true }],
  ] as const)('an entry reconciled only by its %s is unreconciled', async (_field, reconciled) => {
    serveEntry(api, { ...RECONCILED, ...reconciled });

    const result = await unreconcile(91);

    expect(result.exitCode).toBe(0);
    expect(putBody()).toMatchObject({ status: { confirmado: true, conciliado: false }, conciliado: false });
  });

  test.each([
    ['confirmed', 70],
    ['scheduled', 80],
    ['unreconciled card purchase', 90],
  ])('refuses an entry that is not reconciled (%s) and sends nothing', async (_state, id) => {
    const result = await unreconcile(id);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(`Entry ${id} is not reconciled`);
    expect(mutations(api)).toHaveLength(0);
  });

  test('a card purchase turns both toggles off and is planned at its value, on the same invoice', async () => {
    const result = await unreconcile(93);

    expect(result.exitCode).toBe(0);
    expect(putBody()).toMatchObject({
      conta: 202,
      status: { confirmado: false, conciliado: false },
      conciliado: false,
      data: '2026-01-05',
      dataPrevista: '2026-01-16',
      dataEfetiva: null,
      valorPrevisto: -80,
      valorEfetivo: null,
    });
  });

  test.each([
    ['this', false],
    ['following', true],
  ])('--scope %s on a series occurrence sends todos: %p', async (scope, todos) => {
    const result = await unreconcile(92, '--scope', scope, '--json');

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
    expect(putBody()).toMatchObject({ status: { confirmado: true, conciliado: false }, dataEfetiva: '2026-01-11', todos });
    expect(JSON.parse(result.stdout)).toMatchObject({ status: 'confirmado', conciliado: false, scope });
  });

  test('without --scope only the occurrence changes, with the series warning', async () => {
    const result = await unreconcile(92);

    expect(result.exitCode).toBe(0);
    expect(putBody().todos).toBe(false);
    expect(result.stderr).toContain('only this occurrence will be changed');
  });

  test('--scope following is refused on an occurrence the server detached from its series', async () => {
    serveEntry(api, { ...RECONCILED_OCCURRENCE, agendaId: undefined });

    const result = await unreconcile(92, '--scope', 'following');

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('the server no longer links it to the series');
    expect(mutations(api)).toHaveLength(0);
  });

  test('a transfer is unreconciled from either half, as a pair', async () => {
    const result = await unreconcile(TRANSFER_DESTINATION_HALF.id);

    expect(result.exitCode).toBe(0);
    expect(putBody()).toMatchObject({
      transferencia: true,
      status: { confirmado: true, conciliado: false },
      confirmado: true,
      conciliado: false,
      contaOrigem: 201,
      contaDestino: 204,
      valorEfetivo: -300,
      valorEfetivoT: 300,
      dataEfetiva: '2026-01-15',
    });
  });

  test('a transfer out of a card is refused, whichever half the entry is', async () => {
    serveEntry(api, { ...TRANSFER_DESTINATION_HALF, contaT: 202 });

    const result = await unreconcile(TRANSFER_DESTINATION_HALF.id);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('is a transfer out of a credit card');
    expect(mutations(api)).toHaveLength(0);
  });

  test('moving a reconciled entry to a card with --unreconcile leaves the purchase unreconciled', async () => {
    const result = await unreconcile(91, '--account', '202');

    expect(result.exitCode).toBe(0);
    expect(putBody()).toMatchObject({ conta: 202, status: { confirmado: false, conciliado: false }, conciliado: false, dataEfetiva: null });
  });

  test('moving a reconciled purchase off a card with --unreconcile leaves it confirmed', async () => {
    const result = await unreconcile(93, '--account', '201');

    expect(result.exitCode).toBe(0);
    expect(putBody()).toMatchObject({ conta: 201, status: { confirmado: true, conciliado: false }, conciliado: false, dataEfetiva: '2026-01-05', valorEfetivo: -80 });
  });

  test('does not combine with another status flag', async () => {
    const result = await unreconcile(91, '--reconciled');

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('only one of --pending, --confirmed, --reconciled and --unreconcile');
    expect(api.requests).toHaveLength(0);
  });
});
