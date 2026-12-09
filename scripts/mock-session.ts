// GET /v1/frontend/sessao for scripts/mock-api.ts: the one session state every reader shares.
import type { SessionResponse } from '../test/fixtures.js';
import { SESSION_RESPONSE } from '../test/fixtures.js';
import { json } from './mock-http.js';
import { DELETE_PASSWORD, usageSettingsOverride } from './mock-settings.js';

const { ngInit } = SESSION_RESPONSE.payload;
const mdweb = ngInit.usuario.config?.mdweb ?? {};

// The test fixture's preferences and usage settings (usuario.conta.config, which settings,
// entries create and the delete confirmation read; senhaDelecao on under MDCLI_MOCK_DELETE_PASSWORD,
// and any key MDCLI_MOCK_USAGE_SETTINGS sets)
// plus the import preferences import list and run read (payload.ngInit.usuario.config.mdweb:
// conciliacao, v2_conciliacao, importArq). The import settings are the
// web defaults except importArq.obs, on as in real use, so the verify steps keep their links and AI.
// The real state also carries credentials.
const SESSION_STATE: SessionResponse = {
  ...SESSION_RESPONSE,
  payload: {
    ngInit: {
      ...ngInit,
      usuario: {
        ...ngInit.usuario,
        conta: {
          config: {
            ...ngInit.usuario.conta?.config,
            ...(DELETE_PASSWORD ? { senhaDelecao: true } : {}),
            ...usageSettingsOverride(),
          },
        },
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

/** A user whose default currency is not BRL (#419): a fake config with this uid logs in as them. */
const DOLLAR_USER_UID = 'verify-uid-usd';

const DOLLAR_USER_STATE: SessionResponse = {
  ...SESSION_STATE,
  payload: {
    ngInit: {
      ...SESSION_STATE.payload.ngInit,
      usuario: {
        ...SESSION_STATE.payload.ngInit.usuario,
        conta: { config: { ...SESSION_STATE.payload.ngInit.usuario.conta?.config, moeda: 2 } },
      },
    },
  },
};

/** The logged-in session state of the uid the request names, or undefined when this request is not its GET. */
export function sessionRoute(method: string, url: URL): Response | undefined {
  if (method !== 'GET' || url.pathname !== '/api/v1/frontend/sessao') return undefined;
  return json<'GET /v1/frontend/sessao'>(url.searchParams.get('uid') === DOLLAR_USER_UID ? DOLLAR_USER_STATE : SESSION_STATE);
}
