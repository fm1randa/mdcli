import { DEFAULT_API_URL } from '../meu-dinheiro-host.js';
import { asRecord } from '../payload.js';
import { PUBLIC_API_KEY_TIMEOUT_MS } from '../timeouts.js';

const SESSION_URL = `${DEFAULT_API_URL}/v1/frontend/sessao`;

/** The frontend's public API key, served to logged-out visitors too. */
export async function fetchPublicApiKey(): Promise<string | undefined> {
  try {
    const response = await fetch(SESSION_URL, { signal: AbortSignal.timeout(PUBLIC_API_KEY_TIMEOUT_MS) });
    if (!response.ok) return undefined;
    const body: unknown = await response.json();
    const key = asRecord(asRecord(asRecord(body)?.payload)?.api)?.key;
    return typeof key === 'string' && key !== '' ? key : undefined;
  } catch {
    return undefined;
  }
}

export function extractUidFromJwt(token: string): string | null {
  try {
    const [, body, signature, extra] = token.split('.');
    if (body === undefined || signature === undefined || extra !== undefined) return null;

    const payload: unknown = JSON.parse(Buffer.from(body, 'base64').toString('utf-8'));
    const uids = typeof payload === 'object' && payload !== null && 'uids' in payload ? payload.uids : undefined;
    return uids ? String(uids) : null;
  } catch {
    return null;
  }
}
