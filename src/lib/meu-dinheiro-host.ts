// The single owner of the Meu Dinheiro host (#279): every URL, header and
// cookie domain the CLI sends credentials to derives from SITE_DOMAIN.
declare const fromHost: unique symbol;

/** Text this module derives from SITE_DOMAIN for one use; a string written elsewhere does not have the type (#492). */
type HostText<Use extends string> = string & { readonly [fromHost]: Use };
/** An address the login browser opens, reads cookies of or names as Referer. */
export type SiteUrl = HostText<'url'>;
export type SiteOrigin = HostText<'origin'>;
export type ApiUrlPattern = HostText<'api-pattern'>;
export type CookieDomain = HostText<'cookie-domain'>;

function hostText<Use extends string>(text: string): HostText<Use> {
  // eslint-disable-next-line local/no-generic-cast, local/no-type-assertion -- the brand constructor: it is not exported, and every call below derives the text from SITE_DOMAIN.
  return text as HostText<Use>;
}

const SITE_DOMAIN = 'meudinheiroweb.com.br';
const APP_HOST = `app.${SITE_DOMAIN}`;

export const WEB_ORIGIN: SiteOrigin = hostText(`https://${APP_HOST}`);
export const WEB_URL: SiteUrl = hostText(`${WEB_ORIGIN}/`);
export const DEFAULT_API_URL = `${WEB_ORIGIN}/api`;
export const API_URL_PATTERN: ApiUrlPattern = hostText(`${APP_HOST}/api/`);
export const COOKIE_DOMAIN: CookieDomain = hostText(`.${SITE_DOMAIN}`);

/** For tests: the API pattern of a server on this machine. It takes only the port, so it never names another host. */
export function localApiPattern(port: number): ApiUrlPattern {
  return hostText(`127.0.0.1:${port}/api/`);
}
