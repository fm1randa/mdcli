import { t } from './i18n/index.js';
import { asRecord } from './payload.js';

/** The web's window.mdconfig: `payload.ngInit` of the logged-in session state. It carries credentials: read fields, never print it. */
export type WebConfig = Record<string, unknown>;

/**
 * The session state the web boots from, read like session.js: the app runs at /u/<uid>/, whose uid
 * bootstrap.js (line 2) passes on and session.js (line 14) sends as GET /frontend/sessao?uid=; only
 * the "app" branch mounts the app and keeps payload.ngInit as window.mdconfig. The web never runs
 * with defaults in place of the config, so neither do the readers: a failed request (no credentials,
 * an expired session, the network, an HTTP error) rejects with its own error, and a state that is
 * not the logged-in app rejects too (#407).
 * `get` is the authenticated API GET; `uid`, the logged-in user's.
 */
export async function loadWebConfig(get: (endpoint: string) => Promise<unknown>, uid: string | undefined): Promise<WebConfig> {
  const query = new URLSearchParams();
  if (uid) query.set('uid', uid);
  const search = query.toString();
  const state = asRecord(await get(`/v1/frontend/sessao${search ? `?${search}` : ''}`));
  const config = state?.branch === 'app' ? asRecord(asRecord(state.payload)?.ngInit) : null;
  if (config === null) throw new Error(t('errorWebSessionUnreadable'));
  return config;
}
