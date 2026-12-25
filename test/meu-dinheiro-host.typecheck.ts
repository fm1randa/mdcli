// Checked by `bun run typecheck`, never run: each @ts-expect-error fails tsc as "unused" the day a
// login, a cookie read or a write header takes a host written outside src/lib/meu-dinheiro-host.ts
// (#492). The literals are the copies main carried at f41a669 (#279).
import { setupAuthCapture } from '../src/lib/browser-auth.js';
import { getChromeCookieValue } from '../src/lib/browser-session/chromium.js';
import { API_URL_PATTERN, COOKIE_DOMAIN, WEB_ORIGIN, WEB_URL, type SiteOrigin, type SiteUrl } from '../src/lib/meu-dinheiro-host.js';
import type { SiteContext } from '../src/lib/site-context.js';

declare const context: SiteContext;

export async function refusesACopiedAddress(): Promise<void> {
  const page = await context.newPage();
  // @ts-expect-error src/lib/browser-auth.ts:7.
  await page.goto('https://app.meudinheiroweb.com.br/');
  // @ts-expect-error a host built from pieces, which local/no-host-literal does not see.
  await page.goto('https://app.meudinheiroweb' + '.com.br/');
  await page.goto(WEB_URL, { waitUntil: 'networkidle' });
  // @ts-expect-error src/lib/browser-session/index.ts:104 opened the first page of the profile.
  await context.pages()[0].goto('https://app.meudinheiroweb.com.br/');
  // @ts-expect-error src/lib/browser-session/index.ts:140.
  await context.cookies('https://app.meudinheiroweb.com.br/');
  await context.cookies(WEB_URL);
}

export function refusesACopiedDomain(): unknown[] {
  return [
    // @ts-expect-error src/lib/browser-session/index.ts:151.
    getChromeCookieValue('mdauthtoken0', '.meudinheiroweb.com.br'),
    // @ts-expect-error an address is not a cookie domain.
    getChromeCookieValue('mdauthtoken0', WEB_URL),
    getChromeCookieValue('mdauthtoken0', COOKIE_DOMAIN),
    // @ts-expect-error src/lib/browser-auth.ts:8.
    setupAuthCapture(context, () => undefined, 'app.meudinheiroweb.com.br/api/'),
    setupAuthCapture(context, () => undefined, API_URL_PATTERN),
  ];
}

export function refusesACopiedOrigin(): SiteOrigin[] {
  // @ts-expect-error src/lib/api.ts:103.
  const copied: SiteOrigin = 'https://app.meudinheiroweb.com.br';
  return [copied, WEB_ORIGIN];
}

// tsc takes a predicate at its word, so the lint is the check here: the disable is reported as unused,
// and fails, the day local/no-brand-cast stops seeing it (JAR-047).
export function forgesAddress(text: string): SiteUrl | null {
  // eslint-disable-next-line local/no-brand-cast -- the forged predicate the rule must refuse.
  const isAddress = (value: string): value is SiteUrl => value !== '';
  return isAddress(text) ? text : null;
}
