import { json, readJsonBody } from './mock-http.js';

const VALIDATE_PASSWORD_PATH = '/api/v1/usuarios/validarSenha';

// MDCLI_MOCK_DELETE_PASSWORD turns "Senha para exclusão de cadastros" (senhaDelecao) on in the
// session's usage settings (scripts/mock-session.ts), with that synthetic value as the only password
// POST /usuarios/validarSenha accepts. Unset, the setting stays off, as scripts/verify.sh runs the mock.
export const DELETE_PASSWORD = process.env.MDCLI_MOCK_DELETE_PASSWORD;

/**
 * MDCLI_MOCK_USAGE_SETTINGS, a JSON object merged over the session's usage settings, e.g.
 * '{"contatosO":true}' for a required contact (#435). Unset, the fixture's settings stand.
 */
export function usageSettingsOverride(): Record<string, unknown> {
  const raw = process.env.MDCLI_MOCK_USAGE_SETTINGS;
  if (raw === undefined || raw === '') return {};
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('MDCLI_MOCK_USAGE_SETTINGS must be a JSON object');
  }
  return { ...parsed };
}

/** POST /v1/usuarios/validarSenha: true only for the password the mock was started with. */
export async function validatePasswordRoute(req: Request, pathname: string): Promise<Response | undefined> {
  if (req.method !== 'POST' || pathname !== VALIDATE_PASSWORD_PATH) return undefined;
  const body = await readJsonBody(req);
  if (body instanceof Response) return body;
  return json<'POST /v1/usuarios/validarSenha'>(DELETE_PASSWORD !== undefined && body.senha === DELETE_PASSWORD);
}
