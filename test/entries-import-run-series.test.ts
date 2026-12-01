import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE } from './fixtures.js';
import { CONNECTIONS, mockStatement, SINCE } from './import-harness.js';
import { SERIES_CANDIDATES } from '../scripts/mock-import.js';

// #368: the real candidate search (GET /v2/lancamentos, finalidade 3) lists series occurrences with
// agendaId and agenda, scheduled and reconciled. The candidates are the verify mock's own
// (scripts/mock-import.ts): Entry 5101 reconciled on 2026-09-15 and Entry 5102 scheduled on
// 2026-10-15, both -89.90 of agenda 900. Each statement row below falls on one of those days.

const SEPTEMBER = 'dddd1111-1111-4000-8000-000000000001';
const OCTOBER = 'dddd2222-2222-4000-8000-000000000002';

/** The fields both occurrences share, before the overwrite touches the document number. */
const SERIES_FIELDS = {
  description: 'Academia Teste',
  value: -89.9,
  contactId: null,
  categoryId: 11,
  costCenterId: null,
  projectId: null,
  tagIds: [],
};

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/integracao/connections', CONNECTIONS);
  api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/lancamentos/duplicidade', {});
  api.on('GET /v1/frontend/sessao', { branch: 'app', payload: { ngInit: { usuario: { config: { mdweb: {} } } } } });
  api.on('GET /v2/lancamentos', { list: SERIES_CANDIDATES, meta: { total: 2, page: 1, pageSize: 500 } });
  mockStatement(api, [
    { integrationId: SEPTEMBER, descricao: 'Academia Setembro', valor: -89.9, data: '2026-09-15', moeda: 1, ndocumento: 'DOC-SET' },
    { integrationId: OCTOBER, descricao: 'Academia Outubro', valor: -89.9, data: '2026-10-15', moeda: 1, ndocumento: 'DOC-OUT' },
  ], { inicio: '2026-09-01', fim: '2026-10-20' });
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

describe('entries import run over series candidates', () => {
  test('--dry-run --overwrite links each occurrence, overwrites only the scheduled one, and writes nothing', async () => {
    const result = await runCli(
      ['entries', 'import', 'run', '-a', '201', '--since', SINCE, '--ids', 'dddd1111,dddd2222', '-c', '10', '--dry-run', '--overwrite', '--json'],
      { home, api },
    );

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    const document = JSON.parse(result.stdout);
    expect(document.overwrite).toEqual({ value: true, description: false, valueSource: 'flag', descriptionSource: 'preferences' });
    expect(document.imported).toEqual([]);
    expect(document.conciliated).toEqual([
      {
        prefix: 'dddd1111',
        integrationId: SEPTEMBER,
        entryId: 5101,
        wasReconciled: true,
        before: { ...SERIES_FIELDS, documentNumber: null },
        after: { ...SERIES_FIELDS, documentNumber: null },
      },
      {
        prefix: 'dddd2222',
        integrationId: OCTOBER,
        entryId: 5102,
        wasReconciled: false,
        before: { ...SERIES_FIELDS, documentNumber: null },
        after: { ...SERIES_FIELDS, documentNumber: 'DOC-OUT' },
      },
    ]);
    expect(mutations(api)).toEqual([]);
  });
});
