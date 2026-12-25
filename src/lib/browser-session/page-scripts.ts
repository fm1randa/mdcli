/**
 * The code `auth login --session` runs inside the Meu Dinheiro page. Playwright sends each function
 * there as text, so a function here uses only its own variables and the page's globals: eslint.config.js
 * refuses a value import or a top-level variable in this file, and an inline page function elsewhere in
 * `src/**` (JAR-048).
 */

interface LoginConfigRaw {
  mdApiKey?: string;
  mdauthtoken?: string;
  uid?: number | null;
}

/** The globals the web app, and `trapLoginConfig`, keep on the page's window. */
interface MdWindow {
  loginconfig?: LoginConfigRaw;
  __captured_loginconfig?: LoginConfigRaw;
}

declare const window: MdWindow;

/** Keeps the first `loginconfig` the app sets, which a redirect to the dashboard would lose. */
export function trapLoginConfig(): void {
  Object.defineProperty(window, 'loginconfig', {
    set(value: LoginConfigRaw) {
      window.__captured_loginconfig = value;
      Object.defineProperty(window, 'loginconfig', { value, writable: true });
    },
    configurable: true,
  });
}

export function hasLoginConfig(): boolean {
  return Boolean(window.__captured_loginconfig || window.loginconfig);
}

export function readLoginConfig(): LoginConfigRaw | null {
  const config = window.__captured_loginconfig || window.loginconfig;
  if (!config) return null;
  return {
    mdApiKey: config.mdApiKey,
    mdauthtoken: config.mdauthtoken,
    uid: config.uid,
  };
}

/** The id of the first user the login page remembers, or null. */
export function readRememberedUid(): string | null {
  try {
    const rememberedUsers = localStorage.getItem('meudinheiro::rememberedUsers');
    if (!rememberedUsers) return null;
    const users: unknown = JSON.parse(rememberedUsers);
    const first: unknown = Array.isArray(users) ? users[0] : undefined;
    // equivalent-mutant logical -- `in` and `.id` throw on what the test lets through, and the catch answers the same null.
    const id = typeof first === 'object' && first !== null && 'id' in first ? first.id : undefined;
    return id ? String(id) : null;
  } catch {
    return null;
  }
}
