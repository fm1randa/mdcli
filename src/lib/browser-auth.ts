import type { Page, Browser, BrowserContext, Locator } from 'playwright';
import type { AuthConfig } from '../types/index.js';
import { getCredentialsFromOnePassword } from './onepassword.js';
import { t } from './i18n/index.js';
import { detectRecaptchaChallenge, solveRecaptcha } from './captcha.js';
import { API_URL_PATTERN, WEB_URL, type ApiUrlPattern } from './meu-dinheiro-host.js';
import type { SiteContext } from './site-context.js';
import {
  AUTH_CAPTURE_TIMEOUT_MS,
  AUTH_POLL_INTERVAL_MS,
  OTP_INPUT_TIMEOUT_MS,
  OTP_RETRY_DELAY_MS,
  SELECTOR_TIMEOUT_MS,
} from './timeouts.js';

const CHROMIUM_CHANNELS = ['chrome', 'msedge'] as const;

function isChannelNotFoundError(error: unknown): boolean {
  return error instanceof Error && /is not found|Executable doesn't exist/i.test(error.message);
}

async function launchAvailableChromiumChannel(
  launch: (channel: string) => Promise<Browser>
): Promise<Browser> {
  let lastError: unknown;
  for (const channel of CHROMIUM_CHANNELS) {
    try {
      return await launch(channel);
    } catch (error) {
      lastError = error;
      if (!isChannelNotFoundError(error)) {
        throw error;
      }
    }
  }
  throw lastError;
}

const SELECTORS = {
  loginInput: '#container > div > div > form > mdw-input-container > input',
  passwordInput: '#container > div > div > form > div > mdw-input-container > input',
  keepLoggedInCheckbox: '#container > div > div > form > mdw-input-container-checkbox',
  loginButton: '#container > div > div > form > button',
  otpInput: '#container > div > form > div > mdw-input-container > input',
  trustBrowserCheckbox: '#container > div > form > div > mdw-input-container-checkbox',
  continueButton: '#container > div > form > div > div.input-container > button',
} as const;

interface CapturedHeaders {
  authorization?: string;
  mdapikey: string;
  mduid: string;
}

/** The visible login: waiting until the page sends the session headers or the browser closes. */
type LoginCapture =
  | { kind: 'waiting' }
  | { kind: 'captured'; headers: CapturedHeaders }
  | { kind: 'disconnected' };

function extractTokenFromAuth(authorization: string): string {
  return authorization.replace(/^Bearer\s+/i, '');
}

// Login captures must carry authorization: pre-login API traffic can already
// send mdapikey/mduid, and accepting it would close the browser and save a
// token-less auth before the user logs in.
function readRequiredHeaders(headers: Record<string, string>): CapturedHeaders | null {
  const { authorization, mdapikey, mduid } = headers;
  return authorization && mdapikey && mduid ? { authorization, mdapikey, mduid } : null;
}

function validateCapturedAuth(auth: AuthConfig): string[] {
  const missing: string[] = [];
  if (!auth.apiKey) missing.push('apiKey');
  if (!auth.uid) missing.push('uid');
  return missing;
}

export async function captureAuthFromBrowser(): Promise<AuthConfig> {
  const { chromium } = await import('playwright');
  const browser = await launchAvailableChromiumChannel((channel) =>
    chromium.launch({
      headless: false,
      channel,
      args: ['--window-size=1280,800'],
    })
  );

  const login: { state: LoginCapture } = { state: { kind: 'waiting' } };
  browser.on('disconnected', () => {
    if (login.state.kind === 'waiting') login.state = { kind: 'disconnected' };
  });

  const context: SiteContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  // Listen on the whole context: the authenticated traffic often happens in
  // another tab (new tab, popup, a page opened via CDP), not the first page.
  setupAuthCapture(context, (headers) => {
    if (login.state.kind === 'captured') return;
    login.state = { kind: 'captured', headers };
    console.log(t('authHeadersCaptured'));
  });

  await page.goto(WEB_URL);

  console.log(t('authBrowserOpened'));

  while (login.state.kind !== 'captured') {
    if (login.state.kind === 'disconnected') {
      throw new Error(t('errorBrowserClosedEarly'));
    }
    await new Promise((resolve) => setTimeout(resolve, AUTH_POLL_INTERVAL_MS));
  }

  await browser.close();

  const result = login.state.headers;

  const auth: AuthConfig = {
    apiKey: result.mdapikey,
    uid: result.mduid,
    ...(result.authorization ? { token: extractTokenFromAuth(result.authorization) } : {}),
  };

  const missingFields = validateCapturedAuth(auth);
  if (missingFields.length > 0) {
    throw new Error(t('errorAuthIncomplete', missingFields.join(', ')));
  }

  return auth;
}

/**
 * The one visible element `selector` matches. Two of them throw Playwright's
 * strict-mode error, which lists both: typing a password into the first match
 * could fill the wrong field (#489). A hidden duplicate does not count.
 */
async function visibleElement(page: Page, selector: string, timeout = SELECTOR_TIMEOUT_MS): Promise<Locator> {
  const element = page.locator(selector).filter({ visible: true });
  await element.waitFor({ state: 'visible', timeout });
  return element;
}

// Context-wide on purpose: a page-level listener misses requests from any tab
// other than the first one, leaving the login stuck forever.
export function setupAuthCapture(
  context: Pick<BrowserContext, 'on'>,
  onCaptured: (headers: CapturedHeaders) => void,
  apiUrlPattern: ApiUrlPattern = API_URL_PATTERN
): void {
  context.on('request', (request) => {
    if (!request.url().includes(apiUrlPattern)) return;

    const headers = readRequiredHeaders(request.headers());
    if (headers) onCaptured(headers);
  });
}

function headersToAuthConfig(headers: CapturedHeaders): AuthConfig {
  return {
    apiKey: headers.mdapikey,
    uid: headers.mduid,
    ...(headers.authorization ? { token: extractTokenFromAuth(headers.authorization) } : {}),
  };
}

export async function captureAuthHeadless(opItemName: string): Promise<AuthConfig> {
  const credentials = await getCredentialsFromOnePassword(opItemName);

  const { chromium } = await import('playwright');
  const browser = await launchAvailableChromiumChannel((channel) =>
    chromium.launch({
      headless: true,
      channel,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    })
  );

  try {
    const auth = await performHeadlessLogin(browser, credentials, opItemName);
    return auth;
  } finally {
    await browser.close();
  }
}

interface LoginCredentials {
  username: string;
  password: string;
  otp: string;
}

async function fillLoginForm(page: Page, username: string, password: string): Promise<void> {
  await (await visibleElement(page, SELECTORS.loginInput)).pressSequentially(username);
  await (await visibleElement(page, SELECTORS.passwordInput)).pressSequentially(password);
  await (await visibleElement(page, SELECTORS.keepLoggedInCheckbox)).click();
  await (await visibleElement(page, SELECTORS.loginButton)).click();

  const hasCaptcha = await detectRecaptchaChallenge(page);
  if (hasCaptcha) {
    const solved = await solveRecaptcha(page);
    if (!solved) {
      throw new Error(t('errorCaptchaNotSolved'));
    }
  }
}

async function checkForMfaError(page: Page): Promise<boolean> {
  const pageContent = await page.content();
  return pageContent.includes('Código MFA inválido');
}

async function fillOtpForm(page: Page, otp: string): Promise<void> {
  await (await visibleElement(page, SELECTORS.otpInput, OTP_INPUT_TIMEOUT_MS)).pressSequentially(otp);
  await (await visibleElement(page, SELECTORS.trustBrowserCheckbox)).click();
  await (await visibleElement(page, SELECTORS.continueButton)).click();
}

async function retryOtpIfInvalid(page: Page, opItemName: string, maxRetries = 3): Promise<void> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, OTP_RETRY_DELAY_MS));

    const hasError = await checkForMfaError(page);
    if (!hasError) {
      return;
    }

    if (attempt === maxRetries) {
      throw new Error(t('errorOtpMaxRetries'));
    }

    console.log(t('otpInvalidRetry', attempt + 1, maxRetries));

    const freshCredentials = await getCredentialsFromOnePassword(opItemName);

    const otpInput = await visibleElement(page, SELECTORS.otpInput);
    await otpInput.click({ clickCount: 3 });
    await page.keyboard.press('Backspace');
    await otpInput.pressSequentially(freshCredentials.otp);
    await (await visibleElement(page, SELECTORS.continueButton)).click();
  }
}

async function waitForAuthCapture(
  capturedRef: { headers: CapturedHeaders | null },
  timeoutMs = AUTH_CAPTURE_TIMEOUT_MS
): Promise<CapturedHeaders> {
  const startTime = Date.now();

  while (!capturedRef.headers && Date.now() - startTime < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, AUTH_POLL_INTERVAL_MS));
  }

  if (!capturedRef.headers) {
    throw new Error(t('errorAuthCaptureFailed'));
  }

  return capturedRef.headers;
}

async function performHeadlessLogin(
  browser: Browser,
  credentials: LoginCredentials,
  opItemName: string
): Promise<AuthConfig> {
  const context: SiteContext = await browser.newContext();
  const page = await context.newPage();
  const capturedRef: { headers: CapturedHeaders | null } = { headers: null };

  setupAuthCapture(context, (headers) => {
    capturedRef.headers = headers;
  });

  await page.goto(WEB_URL, { waitUntil: 'networkidle' });
  await fillLoginForm(page, credentials.username, credentials.password);
  await fillOtpForm(page, credentials.otp);
  await retryOtpIfInvalid(page, opItemName);

  const capturedHeaders = await waitForAuthCapture(capturedRef);
  const auth = headersToAuthConfig(capturedHeaders);

  const missingFields = validateCapturedAuth(auth);
  if (missingFields.length > 0) {
    throw new Error(t('errorAuthIncomplete', missingFields.join(', ')));
  }

  return auth;
}
