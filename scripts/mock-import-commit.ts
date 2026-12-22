import { idOf, json, badRequest, readJsonBody, type Body } from './mock-http.js';

// The three writes of an Import, for scripts/mock-api.ts: they answer like the API (the CLI reads no
// field of the answer) and refuse a transfer whose body is not the one the web builds (`v()`, mdb.js
// 21039-21097): `transferencia: true` instead of a tipo, and the two Accounts by the sign.

const COMMIT = '/api/v1/lancamentos/importar';
const LINK = '/api/v1/lancamentos/conciliacao';
const MARK = '/api/v1/integracao/transactions/markImported';

type AccountTipo = (conta: unknown) => string | undefined;

/** Why the body is not a transfer the web sends, or null. */
function transferRefusal(entry: Body, accountTipo: AccountTipo): string | null {
  if (entry.transferencia !== true) return 'contaT needs transferencia: true';
  if (entry.tipo !== undefined) return 'a transfer carries no tipo';
  if (typeof entry.valorPrevisto !== 'number') return 'valorPrevisto must be a number';
  const outgoing = entry.valorPrevisto < 0;
  const [origin, destination] = outgoing ? [entry.conta, entry.contaT] : [entry.contaT, entry.conta];
  if (idOf(entry.contaOrigem) !== idOf(origin) || idOf(entry.contaDestino) !== idOf(destination)) {
    return 'contaOrigem and contaDestino must follow the sign of valorPrevisto';
  }
  if (accountTipo(entry.contaOrigem) === undefined || accountTipo(entry.contaDestino) === undefined) return 'unknown account';
  if (outgoing && entry.valorT !== undefined) return 'an outgoing transfer carries no valorT';
  // Only a transfer between two cards names a plastico (mdb.js 21075-21080).
  if (entry.plastico !== undefined) return 'plastico only goes between two cards';
  return null;
}

/** POST markImported, conciliacao or importar, or null for any other request. */
export async function importCommitRoute(req: Request, path: string, accountTipo: AccountTipo): Promise<Response | null> {
  if (req.method !== 'POST' || (path !== COMMIT && path !== LINK && path !== MARK)) return null;
  const body = await readJsonBody(req);
  if (body instanceof Response) return body;
  if (path === MARK) return json<'POST /v1/integracao/transactions/markImported'>({});
  if (path === LINK) return json<'POST /v1/lancamentos/conciliacao'>({});
  if (!Array.isArray(body.lancamentos)) return badRequest('lancamentos must be an array');
  for (const entry of body.lancamentos as Body[]) {
    const refusal = entry.contaT === undefined && entry.transferencia === undefined ? null : transferRefusal(entry, accountTipo);
    if (refusal !== null) return badRequest(refusal);
  }
  return json<'POST /v1/lancamentos/importar'>({});
}
