import type { BankStatementResponse, Entry } from '../src/types/index.js';
import type { GroupRow } from '../test/api-routes.js';
import { json, notFound } from './mock-http.js';
import { localDay } from '../test/helpers.js';
import { CLOSED_INVOICE_CONNECTION_ACCOUNT, CLOSED_INVOICE_STATEMENT } from './mock-closed-invoice.js';
import { PIX_CONNECTION_ACCOUNT, PIX_STATEMENT } from './mock-invoice-payment.js';
import { TRANSFER_CONNECTION_ACCOUNT, TRANSFER_STATEMENT } from './mock-transfer.js';

// GET /v1/integracao/account/:connectionAccount/transactions for scripts/verify.sh, and the AI
// category suggestion it triggers. Fictional ids only. 301 is
// Conta Teste's connection account in mock-connections.ts; 10 is Alimentação (d).

const TRANSACTIONS = /^\/api\/v1\/integracao\/account\/(\d+)\/transactions$/;
const DUPLICATES = '/api/v1/lancamentos/duplicidade';
const AI = '/api/v1/smartmatch/ai';

type BankTransaction = NonNullable<BankStatementResponse['lancamentos']>[number];

const PADARIA = {
  integrationId: 'aaaaaaaa-1111-4000-8000-000000000001',
  descricao: 'Padaria Ficticia',
  valor: -12.34,
  data: '2026-10-07',
  moeda: 1,
  _ca: {
    ait: { d: ['d', 'tok-padaria'] },
    // The real rows always send r as null.
    t: [{ k: { k: 'padaria', v: 'padaria' }, d: [], r: null }],
    // The real income suggestion names the account and the description, and each value its keywords (#522).
    c: { r: { categoria: { v: '20', k: [{ k: 'padaria', v: 'padaria' }] }, conta: { v: 201 }, descricao: { v: 'Padaria' } } },
  },
} satisfies BankTransaction;

// A rule category keeps the AI to the single Padaria token. The value pairs with IMPORT_CANDIDATES,
// so the list links it and the round-trip plans a conciliation.
const MERCADO = {
  integrationId: 'bbbbbbbb-2222-4000-8000-000000000002',
  descricao: 'Mercado Ficticio',
  valor: -20,
  data: '2026-10-08',
  moeda: 1,
  _ca: {
    st: false,
    t: [{ k: { k: 'mercado', v: 'mercado' }, d: ['categoria'] }],
    c: {
      d: { categoria: { v: '11' } },
      r: { categoria: { v: '20' } },
    },
  },
} satisfies BankTransaction;

// The import duplicate lookup below pairs this row with Entry 77, so the list skips it.
const DUPLICADO = {
  integrationId: 'cccccccc-3333-4000-8000-000000000003',
  descricao: 'Cafe Duplicado',
  valor: -5,
  data: '2026-10-09',
  moeda: 1,
  _ca: { c: { d: { categoria: { v: '10' } } } },
} satisfies BankTransaction;

// Already linked to several Entries: RECONCILED_GROUP records it, so the list skips it (#554).
const AGRUPADO = {
  integrationId: 'ffffffff-6666-4000-8000-000000000006',
  descricao: 'Feira Ficticia',
  valor: -33,
  data: '2026-10-12',
  moeda: 1,
  _ca: { c: { d: { categoria: { v: '10' } } } },
} satisfies BankTransaction;

const STATEMENT: BankStatementResponse = {
  inicio: '2026-10-01',
  fim: '2026-10-20',
  saldo: 10.5,
  lancamentos: [PADARIA, MERCADO, DUPLICADO, AGRUPADO],
};

const SERIES_AGENDA = { frequencia: 1, intervalo: 'm', quantidade: 12, primeiraData: '2026-08-15' };

/**
 * Two occurrences of a monthly series (agenda 900), as the real candidate search lists them: the
 * September one reconciled, the October one scheduled. No statement row here shares their value, so
 * the verify steps link nothing new; test/entries-import-run-series.test.ts links them.
 */
export const SERIES_CANDIDATES = [
  {
    id: 5101,
    descricao: 'Academia Teste',
    tipo: 'd',
    valor: -89.9,
    valorPrevisto: -89.9,
    valorEfetivo: -89.9,
    data: '2026-09-15',
    dataPrevista: '2026-09-15',
    dataEfetiva: '2026-09-15',
    dataCompetencia: '2026-09-15',
    parcela: '2/12',
    status: 'conciliado',
    conciliado: true,
    conta: 201,
    categoria: 11,
    tags: [],
    ndocumento: '',
    agendaId: 900,
    agenda: SERIES_AGENDA,
  },
  {
    id: 5102,
    descricao: 'Academia Teste',
    tipo: 'd',
    valor: -89.9,
    valorPrevisto: -89.9,
    data: '2026-10-15',
    dataPrevista: '2026-10-15',
    dataCompetencia: '2026-10-15',
    parcela: '3/12',
    status: 'agendado',
    conciliado: false,
    conta: 201,
    categoria: 11,
    tags: [],
    ndocumento: '',
    agendaId: 900,
    agenda: SERIES_AGENDA,
  },
] satisfies Entry[];

/**
 * Entries only the import candidate search (finalidade 3) returns, so the list can link MERCADO
 * without moving the seeded balances other verify steps assert.
 */
export const IMPORT_CANDIDATES: Entry[] = [
  {
    id: 4321,
    descricao: 'Mercado Existente',
    tipo: 'd',
    valor: -20,
    data: '2026-10-08',
    dataPrevista: '2026-10-08',
    status: 'nconciliado',
    conciliado: false,
    conta: 201,
    categoria: 11,
    tags: [],
  },
  ...SERIES_CANDIDATES,
];

/** The row the candidate search (finalidade 3) returns for the Entries a Group linked: a text id and no integrationId. */
export const RECONCILED_GROUP: GroupRow = {
  id: '4401GL2026-10-12',
  descricao: 'Feira parte 1, Feira parte 2',
  valor: -33,
  data: '2026-10-12',
  dataPrevista: '2026-10-12',
  dataEfetiva: '2026-10-12',
  status: 'conciliado',
  conciliado: true,
  conta: 201,
  tags: [],
};

const DUPLICATE_ENTRIES = { '2026-10-09': [{ id: 77, valor: -5 }] };

/**
 * Conta Teste (201) with a last statement (dataUltimoExtrato) 3 days ago, local time, with the time the API adds:
 * inside the 90-day window whatever day verify runs on, so import list without --since loads from it.
 */
export function withRecentStatement<T extends { id: number }>(account: T): T {
  if (account.id !== 201) return account;
  return { ...account, dataUltimoExtrato: `${localDay(-3)}T00:00:00` };
}

/**
 * The fictional statements for connection accounts 301, 304, 305 and 306 and the AI answer, or null for any other request.
 * The Import commit is in mock-import-commit.ts.
 */
export function importRoute(method: string, url: URL): Response | null {
  if (method === 'GET' && url.pathname === DUPLICATES) return json<'GET /v1/lancamentos/duplicidade'>(DUPLICATE_ENTRIES);
  if (method === 'POST' && url.pathname === AI) return json<'POST /v1/smartmatch/ai'>([10]);
  const match = TRANSACTIONS.exec(url.pathname);
  if (!match || method !== 'GET') return null;
  if (match[1] === String(CLOSED_INVOICE_CONNECTION_ACCOUNT)) return json<`GET /v1/integracao/account/${number}/transactions`>(CLOSED_INVOICE_STATEMENT);
  if (match[1] === String(PIX_CONNECTION_ACCOUNT)) return json<`GET /v1/integracao/account/${number}/transactions`>(PIX_STATEMENT);
  if (match[1] === String(TRANSFER_CONNECTION_ACCOUNT)) return json<`GET /v1/integracao/account/${number}/transactions`>(TRANSFER_STATEMENT);
  if (match[1] !== '301') return notFound();
  return json<`GET /v1/integracao/account/${number}/transactions`>(STATEMENT);
}
