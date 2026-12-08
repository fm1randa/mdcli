import { USAGE_SETTINGS } from '../test/fixtures.js';
import { json, readJsonBody } from './mock-http.js';

// GET /v1/usuarios/configuracoes: the account's usage settings, the object the web's
// /configuracoes page saves with PUT { config } (mdb.js 60050-60062). Synthetic values; every
// field requirement is off, so the entries create steps of scripts/verify.sh need no extra flag.
const SETTINGS_PATH = '/api/v1/usuarios/configuracoes';
const VALIDATE_PASSWORD_PATH = '/api/v1/usuarios/validarSenha';

// MDCLI_MOCK_DELETE_PASSWORD turns "Senha para exclusão de cadastros" (senhaDelecao) on, with
// that synthetic value as the only password POST /usuarios/validarSenha accepts. Unset, the
// setting stays off, as scripts/verify.sh runs the mock.
const deletePassword = process.env.MDCLI_MOCK_DELETE_PASSWORD;

export function settingsRoute(method: string, pathname: string): Response | undefined {
  if (method !== 'GET' || pathname !== SETTINGS_PATH) return undefined;
  return json<'GET /v1/usuarios/configuracoes'>(deletePassword ? { ...USAGE_SETTINGS, senhaDelecao: true } : USAGE_SETTINGS);
}

/** POST /v1/usuarios/validarSenha: true only for the password the mock was started with. */
export async function validatePasswordRoute(req: Request, pathname: string): Promise<Response | undefined> {
  if (req.method !== 'POST' || pathname !== VALIDATE_PASSWORD_PATH) return undefined;
  const body = await readJsonBody(req);
  if (body instanceof Response) return body;
  return json<'POST /v1/usuarios/validarSenha'>(deletePassword !== undefined && body.senha === deletePassword);
}
