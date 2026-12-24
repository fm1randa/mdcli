import { t } from '../i18n/index.js';
import type { AuthConfig } from '../../types/index.js';
import { getChromeCookieValue, getChromeProfilePath, getEdgeProfilePath } from './chromium.js';
import { getFirefoxProfilePath } from './firefox.js';
import { extractUidFromJwt, fetchPublicApiKey } from './jwt.js';
import { readUnlessGone } from './page-read.js';
import { cleanupTempDir, copyProfileToTemp } from './profile-copy.js';
import { setupAuthCapture } from '../browser-auth.js';
import { COOKIE_DOMAIN, WEB_URL } from '../meu-dinheiro-host.js';
import type { SiteContext } from '../site-context.js';
import { SESSION_BROWSER_LAUNCH_TIMEOUT_MS, SESSION_POLL_INTERVAL_MS, SESSION_SIGNAL_DEADLINE_MS } from '../timeouts.js';


export {
  getChromeProfilePath,
  getEdgeProfilePath,
  checkChromeProfileReadable,
  checkEdgeProfileReadable,
} from './chromium.js';
export { getFirefoxProfilePath, parseFirefoxInstallDefaults } from './firefox.js';


interface LoginConfigRaw {
  mdApiKey?: string;
  mdauthtoken?: string;
  uid?: number | null;
}

interface MdWindow {
  loginconfig?: LoginConfigRaw;
  __captured_loginconfig?: LoginConfigRaw;
}

interface BrowserSessionOptions {
  browser: 'chrome' | 'firefox' | 'edge';
  timeout?: number;
}

export async function extractSessionFromBrowser(
  options?: BrowserSessionOptions
): Promise<AuthConfig> {
  const browserType = options?.browser ?? 'chrome';
  const profilePath =
    browserType === 'chrome'
      ? getChromeProfilePath()
      : browserType === 'edge'
        ? getEdgeProfilePath()
        : getFirefoxProfilePath();

  let tempDir: string | null = null;

  try {
    tempDir = await copyProfileToTemp(profilePath, browserType);

    const { chromium, firefox } = await import('playwright');
    const browserLauncher = browserType === 'firefox' ? firefox : chromium;
    const channel = browserType === 'chrome' ? 'chrome' : browserType === 'edge' ? 'msedge' : undefined;
    let context: SiteContext;
    try {
      context = await browserLauncher.launchPersistentContext(tempDir, {
        headless: true,
        channel,
        timeout: SESSION_BROWSER_LAUNCH_TIMEOUT_MS,
      });
    } catch (error) {
      if (error instanceof Error && /Timeout .*exceeded/i.test(error.message)) {
        throw new Error(t('errorBrowserLaunchTimeout'), { cause: error });
      }
      throw error;
    }

    try {
      const page = context.pages()[0] ?? (await context.newPage());

      // Capture loginconfig via setter trap - prevents losing it if page redirects to dashboard
      await page.addInitScript(() => {
        // eslint-disable-next-line local/no-type-assertion -- this runs inside the web page through evaluate, where the app defines the MdWindow globals and nothing can be imported.
        const browserWindow = globalThis as typeof globalThis & MdWindow;
        // eslint-disable-next-line local/no-raw-spawn -- this runs inside the web page, where globalThis is the page's window and holds no Bun.
        Object.defineProperty(browserWindow, 'loginconfig', {
          set(value: LoginConfigRaw) {
            browserWindow.__captured_loginconfig = value;
            // eslint-disable-next-line local/no-raw-spawn -- this runs inside the web page, where globalThis is the page's window and holds no Bun.
            Object.defineProperty(browserWindow, 'loginconfig', { value, writable: true });
          },
          configurable: true,
        });
      });

      // Fallback signal: if the app is already authenticated, it skips the
      // login page entirely and goes straight to loading dashboard data --
      // loginconfig may never be set in that path, but the real API calls
      // still carry the auth headers, so capture those too. Authorization is
      // required: pre-login traffic can already send mdapikey/mduid, and
      // accepting it would save a token-less auth from a logged-out profile.
      // Context-wide, same as auth login --browser (#63): a page-level
      // listener misses API traffic from another tab/popup during the wait.
      const apiHeadersRef: { captured: { authorization?: string; mdapikey: string; mduid: string } | null } = {
        captured: null,
      };
      setupAuthCapture(context, (headers) => {
        if (apiHeadersRef.captured) return;
        apiHeadersRef.captured = headers;
      });

      await page.goto(WEB_URL, { waitUntil: 'domcontentloaded' });

      // Wait for whichever signal shows up first: the Angular app setting
      // loginconfig (unauthenticated -> login page), or a real API request
      // carrying auth headers (already authenticated -> straight to
      // dashboard, loginconfig may never be set at all).
      const deadline = Date.now() + SESSION_SIGNAL_DEADLINE_MS;
      while (Date.now() < deadline && !apiHeadersRef.captured) {
        // The SPA can navigate mid-poll (login -> dashboard), destroying the
        // execution context. That just means "not yet" — retry until the
        // deadline instead of failing the whole extraction.
        const hasLoginConfig = await readUnlessGone(() =>
          page.evaluate(() => {
            // eslint-disable-next-line local/no-type-assertion -- this runs inside the web page through evaluate, where the app defines the MdWindow globals and nothing can be imported.
            const browserWindow = globalThis as typeof globalThis & MdWindow;
            return Boolean(browserWindow.__captured_loginconfig || browserWindow.loginconfig);
          })
        );
        if (hasLoginConfig) break;
        await new Promise((resolve) => setTimeout(resolve, SESSION_POLL_INTERVAL_MS));
      }

      // Same navigation hazard as above: fall through to the cookie and
      // captured-header fallbacks instead of throwing.
      const loginConfig = await readUnlessGone(() =>
        page.evaluate((): LoginConfigRaw | null => {
          // eslint-disable-next-line local/no-type-assertion -- this runs inside the web page through evaluate, where the app defines the MdWindow globals and nothing can be imported.
          const browserWindow = globalThis as typeof globalThis & MdWindow;
          const config = browserWindow.__captured_loginconfig || browserWindow.loginconfig;
          if (!config) return null;
          return {
            mdApiKey: config.mdApiKey,
            mdauthtoken: config.mdauthtoken,
            uid: config.uid,
          };
        })
      );

      const cookies = await context.cookies(WEB_URL);
      const authCookie = cookies.find((c) => c.name === 'mdauthtoken0');

      const capturedApiHeaders = apiHeadersRef.captured;

      let token =
        loginConfig?.mdauthtoken ??
        authCookie?.value ??
        (capturedApiHeaders?.authorization?.replace(/^Bearer\s+/i, '') ?? '');

      if (!token && browserType === 'chrome') {
        token = getChromeCookieValue('mdauthtoken0', COOKIE_DOMAIN) ?? '';
      }

      // The current frontend no longer sets window.loginconfig: it reads the
      // public API key from /frontend/sessao instead. A copied Chrome profile
      // also loses its encrypted cookies, so the token above may only come
      // from the Keychain fallback -- pair it with that public key.
      const apiKey =
        loginConfig?.mdApiKey ??
        capturedApiHeaders?.mdapikey ??
        (token ? await fetchPublicApiKey() : undefined);

      if (!apiKey) {
        if (!loginConfig && !capturedApiHeaders && !token) {
          throw new Error(t('errorNotLoggedIn'));
        }
        throw new Error(t('errorAuthConfigNotFound'));
      }

      let uid =
        loginConfig?.uid != null
          ? String(loginConfig.uid)
          : capturedApiHeaders?.mduid ?? extractUidFromJwt(token);

      // Fallback: read uid from localStorage rememberedUsers
      if (!uid) {
        // Same navigation hazard as above.
        uid = await readUnlessGone(() =>
          page.evaluate(() => {
            try {
              const rememberedUsers = localStorage.getItem('meudinheiro::rememberedUsers');
              if (!rememberedUsers) return null;
              const users: unknown = JSON.parse(rememberedUsers);
              const first: unknown = Array.isArray(users) ? users[0] : undefined;
              const id = typeof first === 'object' && first !== null && 'id' in first ? first.id : undefined;
              return id ? String(id) : null;
            } catch {
              return null;
            }
          })
        );
      }

      if (!uid) {
        throw new Error(t('errorUserIdUnknown'));
      }

      return {
        apiKey,
        uid,
        ...(token ? { token } : {}),
      };
    } finally {
      await context.close();
    }
  } finally {
    if (tempDir) {
      await cleanupTempDir(tempDir);
    }
  }
}
