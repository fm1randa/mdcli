// GET /v1/integracao/connections and PUT /v1/integracao/connection/update/:id
// for scripts/verify.sh. Fictional ids only.
// 201 and 202 are Conta Teste and Cartão Teste in the shared account fixture.
// 303 has no Meu Dinheiro Account.
// No account carries a summary: like the real GET, which rarely has one (the web gets it from the sync PUT).
import { appendFileSync } from 'node:fs';
import type { Account, ConnectionsResponse, SyncRequestResponse } from '../src/types/index.js';
import { parseInteger } from '../src/utils/parse.js';
import { badRequest, json, notFound } from './mock-http.js';

const CONNECTIONS_PATH = '/api/v1/integracao/connections';
const UPDATE_PATH = /^\/api\/v1\/integracao\/connection\/update\/(\d+)$/;

// Fast enough for verify.sh, positive as the real statusCheckWindow.
const MOCK_STATUS_CHECK_WINDOW_SECONDS = 0.05;

// The health fields come in the real GET's shape: ISO timestamps, a connector object and
// `canLoadTransactions` per account. A clean run: SUCCESS, every account loads. Every real connection
// sends a non-empty statusDescription, SUCCESS included (real use 2026-12-07).
// status 1 on an account without `conta` is the web's "not linked yet" (_a = 1, mdb.js 7647, 13651).
const LOADS = { canLoadTransactions: true, lastVerifiedAt: null, status: 1, autoImport: false };
const CHECKING_INFO = { accountName: 'Conta Teste Banco', balance: 0 };
const CARD_INFO = {
  accountName: 'Cartão Teste Banco',
  balanceDueDate: '2026-03-16',
  balanceCloseDate: '2026-03-08',
  creditLimit: 1000,
  plastics: ['Titular Teste'],
};

const MOCK_CONNECTIONS: ConnectionsResponse = [
  {
    id: 501,
    status: 'UPDATED',
    executionStatus: 'SUCCESS',
    statusDescription: 'Sincronização concluída',
    lastUpdatedAt: null,
    nextUpdateAt: null,
    // 0, as on every real Connection (test/import-harness.ts).
    markImportedWindowDays: 0,
    statusCheckWindow: MOCK_STATUS_CHECK_WINDOW_SECONDS,
    connector: {
      id: 901,
      name: 'Banco Teste',
      icon: 'teste',
      banco: { id: 'teste', nome: 'Banco Teste', img: 'teste', tipo: ['CONTA CORRENTE'] },
      // null, as the real GET sent them (#522).
      status: null,
      stable: null,
      auto: true,
      engine: 'pluggy',
      isOpenFinance: true,
      credentials: [{ name: 'usuario', type: 'text' }],
    },
    accounts: [
      { id: 301, type: 'CONTA CORRENTE', conta: 201, creationInfo: CHECKING_INFO, ...LOADS },
      { id: 302, type: 'CARTAOCREDITO', conta: 202, creationInfo: CARD_INFO, ...LOADS },
      { id: 303, type: 'CARTAOCREDITO', creationInfo: CARD_INFO, ...LOADS },
      // Cartão Teste Fechado (mock-closed-invoice.ts).
      { id: 304, type: 'CARTAOCREDITO', conta: 206, creationInfo: CARD_INFO, ...LOADS },
      // Conta Teste Pix, which pays Cartão Teste Pagamento (mock-invoice-payment.ts).
      { id: 305, type: 'CONTA CORRENTE', conta: 208, creationInfo: CHECKING_INFO, ...LOADS },
      // Poupança Teste, whose statement carries transfer rules (mock-transfer.ts, #366).
      { id: 306, type: 'POUPANCA', conta: 204, creationInfo: { ...CHECKING_INFO, savings: true }, ...LOADS },
    ],
  },
];

/** The account with `connection` and `connectionAccount`, which GET /v1/cadastros/contas sends on a linked account only. */
export function withConnection(account: Account): Account {
  for (const connection of MOCK_CONNECTIONS) {
    const row = connection.accounts?.find((item) => item.conta === account.id);
    if (row) return { ...account, connection: connection.id, connectionAccount: row.id };
  }
  return account;
}

/** Every connection was last updated now and syncs again in a day, so the import has nothing to warn about. */
function freshTimestamps(): void {
  const current = Date.now();
  for (const connection of MOCK_CONNECTIONS) {
    connection.lastUpdatedAt = new Date(current).toISOString();
    connection.nextUpdateAt = new Date(current + 24 * 60 * 60 * 1000).toISOString();
    for (const account of connection.accounts ?? []) account.lastVerifiedAt = connection.lastUpdatedAt;
  }
}

// The GETs after a Sync show UPDATING twice, so the CLI has a progress line,
// and the following one shows the final status.
let checksBeforeFinalStatus = 0;

/** One JSON line per request when MDCLI_MOCK_LOG is set, with the query string when there is one. Unset, the mock stays quiet. */
export function recordMockRequest(method: string, pathname: string, search: string): void {
  const file = process.env.MDCLI_MOCK_LOG;
  if (!file) return;
  const line = search === '' ? { method, path: pathname } : { method, path: pathname, query: search.slice(1) };
  appendFileSync(file, `${JSON.stringify(line)}\n`);
}

function syncResponse(id: number): Response {
  const connection = MOCK_CONNECTIONS.find((item) => item.id === id);
  if (!connection) return notFound();
  connection.status = 'UPDATING';
  checksBeforeFinalStatus = 2;
  const body: SyncRequestResponse = {
    id,
    status: connection.status,
    statusCheckWindow: MOCK_STATUS_CHECK_WINDOW_SECONDS,
  };
  return json<`PUT /v1/integracao/connection/update/${number}`>(body);
}

/** The connections list or the Sync PUT answer, or null when this request is neither. */
export function connectionsRoute(method: string, pathname: string): Response | null {
  const update = UPDATE_PATH.exec(pathname);
  if (update && method === 'PUT') {
    const id = parseInteger(update[1] ?? '', 1);
    return id === undefined ? badRequest('invalid id') : syncResponse(id);
  }
  if (pathname !== CONNECTIONS_PATH || method !== 'GET') return null;

  if (checksBeforeFinalStatus > 0) {
    checksBeforeFinalStatus -= 1;
  } else {
    for (const connection of MOCK_CONNECTIONS) {
      if (connection.status === 'UPDATING') connection.status = 'UPDATED';
    }
  }
  freshTimestamps();
  return json<'GET /v1/integracao/connections'>(MOCK_CONNECTIONS);
}
