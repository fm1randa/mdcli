// GET /v1/frontend/sessao for scripts/mock-api.ts: the one session state every reader shares.
import type { SessionResponse } from '../test/fixtures.js';
import { SESSION_RESPONSE } from '../test/fixtures.js';
import { json } from './mock-http.js';

const { ngInit } = SESSION_RESPONSE.payload;
const mdweb = ngInit.usuario.config?.mdweb ?? {};

// The test fixture's preferences plus the import preferences import list and run read
// (payload.ngInit.usuario.config.mdweb: conciliacao, v2_conciliacao, importArq), the account's
// Observações field, and the accrual view entries summary --regime needs. The import settings are the
// web defaults except importArq.obs, on as in real use, so the verify steps keep their links and AI.
// The real state also carries credentials.
const SESSION_STATE: SessionResponse = {
  ...SESSION_RESPONSE,
  payload: {
    ngInit: {
      ...ngInit,
      usuario: {
        ...ngInit.usuario,
        conta: { config: { ...ngInit.usuario.conta?.config, visaoCompetencia: true, observacoes: true } },
        config: {
          mdweb: {
            ...mdweb,
            conciliacao: { o: 'd', s: false, sd: true },
            v2_conciliacao: { c: 4, ia: 1 },
            importArq: { r: true, obs: true },
          },
        },
      },
    },
  },
};

/** The logged-in session state, or undefined when this request is not its GET. */
export function sessionRoute(method: string, pathname: string): Response | undefined {
  if (method !== 'GET' || pathname !== '/api/v1/frontend/sessao') return undefined;
  return json<'GET /v1/frontend/sessao'>(SESSION_STATE);
}
