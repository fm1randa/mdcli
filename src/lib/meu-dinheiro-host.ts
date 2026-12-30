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

// One constructor per brand, none exported: each writes the format its brand names, so a domain never passes for an address.

function siteOrigin(host: string): SiteOrigin {
  // eslint-disable-next-line local/no-type-assertion -- the brand constructor: the text is an https origin, and only this module brands one.
  return `https://${host}` as SiteOrigin;
}

function siteUrl(origin: SiteOrigin): SiteUrl {
  // eslint-disable-next-line local/no-type-assertion -- the brand constructor: the text is the root of a branded origin, and only this module brands an address.
  return `${origin}/` as SiteUrl;
}

function apiUrlPattern(host: string): ApiUrlPattern {
  // eslint-disable-next-line local/no-type-assertion -- the brand constructor: the text is the API path of a host, and only this module brands a pattern.
  return `${host}/api/` as ApiUrlPattern;
}

function cookieDomain(domain: string): CookieDomain {
  // eslint-disable-next-line local/no-type-assertion -- the brand constructor: the text is a domain with its leading dot, and only this module brands one.
  return `.${domain}` as CookieDomain;
}

const SITE_DOMAIN = 'meudinheiroweb.com.br';
const APP_HOST = `app.${SITE_DOMAIN}`;

export const WEB_ORIGIN: SiteOrigin = siteOrigin(APP_HOST);
export const WEB_URL: SiteUrl = siteUrl(WEB_ORIGIN);
export const DEFAULT_API_URL = `${WEB_ORIGIN}/api`;
export const API_URL_PATTERN: ApiUrlPattern = apiUrlPattern(APP_HOST);
export const COOKIE_DOMAIN: CookieDomain = cookieDomain(SITE_DOMAIN);

/** For tests: the API pattern of a server on this machine. It takes only the port, so it never names another host. */
export function localApiPattern(port: number): ApiUrlPattern {
  return apiUrlPattern(`127.0.0.1:${port}`);
}
