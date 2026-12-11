import { logger } from '../../utils/logger.js';
import { t } from '../../lib/i18n/index.js';
import type { MessageKey } from '../../lib/i18n/types.js';
import { getOpItem, setOpItem } from '../../lib/config.js';
import { captureAuthFromBrowser, captureAuthHeadless } from '../../lib/browser-auth.js';
import { extractSessionFromBrowser } from '../../lib/browser-session/index.js';
import type { AuthConfig, AuthMethod } from '../../types/index.js';

async function promptManualAuth(): Promise<AuthConfig> {
  const { input, password } = await import('@inquirer/prompts');
  logger.info(t('authManualIntro'));
  logger.blank();

  const apiKey = await input({
    message: t('authApiKeyPrompt'),
    validate: (value) => (value.trim() !== '' ? true : t('authApiKeyRequired')),
  });

  const uid = await input({
    message: t('authUidPrompt'),
    validate: (value) => (value.trim() !== '' ? true : t('authUidRequired')),
  });

  const token = await password({
    message: t('authBearerTokenPrompt'),
    mask: '*',
  });

  return { apiKey, uid, ...(token ? { token } : {}) };
}

async function resolveOpItemName(providedItem?: string): Promise<string> {
  if (providedItem) {
    return providedItem;
  }

  const savedItem = getOpItem();
  if (savedItem) {
    return savedItem;
  }

  const { input } = await import('@inquirer/prompts');
  return input({
    message: t('authOpItemPrompt'),
    default: 'MeuDinheiroWeb',
  });
}

export interface LoginAttempt {
  auth: AuthConfig;
  method: AuthMethod;
}

export async function runChromeSession(): Promise<LoginAttempt> {
  logger.info(t('authExtractingChrome'));
  const auth = await extractSessionFromBrowser({ browser: 'chrome' });
  return { auth, method: 'browser-chrome' };
}

export async function runEdgeSession(): Promise<LoginAttempt> {
  logger.info(t('authExtractingEdge'));
  const auth = await extractSessionFromBrowser({ browser: 'edge' });
  return { auth, method: 'browser-edge' };
}

export async function runFirefoxSession(): Promise<LoginAttempt> {
  logger.info(t('authExtractingFirefox'));
  const auth = await extractSessionFromBrowser({ browser: 'firefox' });
  return { auth, method: 'browser-firefox' };
}

export async function runOnePassword(itemOverride?: string): Promise<LoginAttempt> {
  const itemName = await resolveOpItemName(itemOverride);
  const isNewItem = getOpItem() !== itemName;

  logger.info(t('authStartingOnePassword', itemName));
  const auth = await captureAuthHeadless(itemName);

  if (isNewItem) {
    setOpItem(itemName);
    logger.info(t('authOpItemSaved', itemName));
    logger.info(t('authOpItemChangeHint'));
  }

  return { auth, method: '1password' };
}

export async function runBrowserManual(): Promise<LoginAttempt> {
  logger.info(t('authStartingBrowser'));
  const auth = await captureAuthFromBrowser();
  return { auth, method: 'browser-manual' };
}

export async function runManualEntry(): Promise<LoginAttempt> {
  const auth = await promptManualAuth();
  return { auth, method: 'manual' };
}

export function runPreferredMethod(method: AuthMethod): Promise<LoginAttempt> {
  switch (method) {
    case 'browser-chrome':
      return runChromeSession();
    case 'browser-edge':
      return runEdgeSession();
    case 'browser-firefox':
      return runFirefoxSession();
    case '1password':
      return runOnePassword();
    case 'browser-manual':
      return runBrowserManual();
    case 'manual':
      return runManualEntry();
  }
}

export function isInteractiveTerminal(): boolean {
  return process.stdin.isTTY === true && process.stdout.isTTY === true;
}

// The prompt's values form a literal union, so the switch below must name each
// one: a new entry without a case fails typecheck and switch-exhaustiveness-check.
const FALLBACK_CHOICES = [
  { value: 'chrome', label: 'authFallbackChrome', method: 'browser-chrome' },
  { value: 'edge', label: 'authFallbackEdge', method: 'browser-edge' },
  { value: 'firefox', label: 'authFallbackFirefox', method: 'browser-firefox' },
  { value: '1password', label: 'authFallbackOnePassword', method: '1password' },
  { value: 'browser', label: 'authFallbackBrowser', method: 'browser-manual' },
  { value: 'manual', label: 'authFallbackManual', method: 'manual' },
] as const satisfies readonly { value: string; label: MessageKey; method: AuthMethod }[];

type FallbackChoice = (typeof FALLBACK_CHOICES)[number]['value'] | 'abort';

export async function runFallbackPrompt(excludeMethod: AuthMethod): Promise<LoginAttempt | null> {
  const choices = FALLBACK_CHOICES.filter((c) => c.method !== excludeMethod);

  const { select } = await import('@inquirer/prompts');
  const fallbackChoice = await select<FallbackChoice>({
    message: t('authChooseMethod'),
    choices: [...choices.map(({ value, label }) => ({ value, name: t(label) })), { value: 'abort', name: t('authCancel') }],
  });

  switch (fallbackChoice) {
    case 'chrome':
      return runChromeSession();
    case 'edge':
      return runEdgeSession();
    case 'firefox':
      return runFirefoxSession();
    case '1password':
      return runOnePassword();
    case 'browser':
      return runBrowserManual();
    case 'manual':
      return runManualEntry();
    case 'abort':
      return null;
  }
}
