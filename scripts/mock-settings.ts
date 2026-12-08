import { USAGE_SETTINGS } from '../test/fixtures.js';
import { json } from './mock-http.js';

// GET /v1/usuarios/configuracoes: the account's usage settings, the object the web's
// /configuracoes page saves with PUT { config } (mdb.js 60050-60062). Synthetic values; every
// field requirement is off, so the entries create steps of scripts/verify.sh need no extra flag.
const SETTINGS_PATH = '/api/v1/usuarios/configuracoes';

export function settingsRoute(method: string, pathname: string): Response | undefined {
  if (method !== 'GET' || pathname !== SETTINGS_PATH) return undefined;
  return json<'GET /v1/usuarios/configuracoes'>(USAGE_SETTINGS);
}
