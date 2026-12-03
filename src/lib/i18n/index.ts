import { createRequire } from 'node:module';
import type { Catalog, MessageArgs, MessageKey } from './types.js';

const require = createRequire(import.meta.url);

/** The languages the CLI ships, in the order the error message lists them. */
const LANGUAGES = ['pt-BR', 'en'] as const;

export type Language = (typeof LANGUAGES)[number];

/** The maintainer's choice: Brazilian Portuguese, never inferred from the system locale. */
const DEFAULT_LANGUAGE: Language = 'pt-BR';

/**
 * Only the chosen language is loaded: the other catalog stays on disk, so a
 * `mdcli entries list` in pt-BR never pays to parse the English messages. The
 * catalog is pure data, so a synchronous `require` keeps `t()` sync.
 */
const CATALOGS: Partial<Record<Language, Catalog>> = {};

const LOADERS: Record<Language, () => Catalog> = {
  // eslint-disable-next-line local/no-type-assertion -- a lazy require is untyped; the module is the catalog this repository ships, and the catalog-keys test loads it.
  'pt-BR': () => (require('./pt-BR.ts') as { ptBRCatalog: Catalog }).ptBRCatalog,
  // eslint-disable-next-line local/no-type-assertion -- a lazy require is untyped; the module is the catalog this repository ships, and the catalog-keys test loads it.
  en: () => (require('./en.ts') as { enCatalog: Catalog }).enCatalog,
};

function catalog(language: Language): Catalog {
  CATALOGS[language] ??= LOADERS[language]();
  return CATALOGS[language];
}

/** The accepted values as the error message lists them: "pt-BR, en". */
export function acceptedLanguages(): string {
  return LANGUAGES.join(', ');
}

/**
 * A language name, or undefined when it is not one of ours. Case-insensitive,
 * and accepts the obvious variants of each language: `pt`, `pt-BR`, `pt_BR`,
 * `pt-br`, `en`, `en-US`, `en_us`, and other `pt-*`/`en-*` tags.
 */
function parseLanguage(value: string): Language | undefined {
  const normalized = value.trim().toLowerCase().replace(/_/g, '-');
  if (normalized === 'pt' || normalized.startsWith('pt-')) return 'pt-BR';
  if (normalized === 'en' || normalized.startsWith('en-')) return 'en';
  return undefined;
}

/** `--lang <value>` or `--lang=<value>`, anywhere in argv; the last one wins. */
function readLanguageFlag(argv: readonly string[]): { found: boolean; value?: string } {
  let found = false;
  let value: string | undefined;
  // The argument after `--lang` is its value, consumed even when it looks like a flag.
  let expectsValue = false;
  for (const arg of argv) {
    if (expectsValue) {
      value = arg.startsWith('-') ? undefined : arg;
      expectsValue = false;
    } else if (arg === '--lang') {
      found = true;
      value = undefined;
      expectsValue = true;
    } else if (arg.startsWith('--lang=')) {
      found = true;
      value = arg.slice('--lang='.length);
    }
  }
  return { found, value };
}

/** argv without the `--lang` flag and its value: the language is resolved before commander parses. */
export function stripLanguageFlag(argv: readonly string[]): string[] {
  const result: string[] = [];
  let skipValue = false;
  for (const arg of argv) {
    if (skipValue) {
      skipValue = false;
    } else if (arg === '--lang') {
      skipValue = true;
    } else if (!arg.startsWith('--lang=')) {
      result.push(arg);
    }
  }
  return result;
}

interface LanguageSelection {
  language: Language;
  /** The value that was refused, or '' when --lang had no value. */
  invalid?: string;
}

/**
 * The language, in this precedence: --lang > MDCLI_LANG > pt-BR. LANG,
 * LC_ALL and LC_MESSAGES are deliberately ignored: a system locale of en_US or
 * C (common on macOS and in CI) would silently override the pt-BR default.
 */
function selectLanguage(
  argv: readonly string[],
  env: Record<string, string | undefined> = process.env,
): LanguageSelection {
  const flag = readLanguageFlag(argv);
  if (flag.found) {
    if (flag.value === undefined || flag.value === '') {
      return { language: DEFAULT_LANGUAGE, invalid: '' };
    }
    const language = parseLanguage(flag.value);
    return language === undefined
      ? { language: DEFAULT_LANGUAGE, invalid: flag.value }
      : { language };
  }

  const fromEnv = env.MDCLI_LANG;
  if (fromEnv !== undefined && fromEnv.trim() !== '') {
    const language = parseLanguage(fromEnv);
    return language === undefined
      ? { language: DEFAULT_LANGUAGE, invalid: fromEnv }
      : { language };
  }

  return { language: DEFAULT_LANGUAGE };
}

let currentLanguage: Language = DEFAULT_LANGUAGE;
let refusedLanguage: string | undefined;

/**
 * Resolves the language once, before the command tree is built, so help text
 * and messages are created in the right language. Called by
 * src/lib/i18n/bootstrap.ts, which bin/cli.ts imports first.
 */
export function bootstrapLanguage(
  argv: readonly string[] = process.argv,
  env: Record<string, string | undefined> = process.env,
): void {
  const selection = selectLanguage(argv, env);
  currentLanguage = selection.language;
  refusedLanguage = selection.invalid;
}

/** The language value that was refused at startup, if any. */
export function refusedLanguageValue(): string | undefined {
  return refusedLanguage;
}

export function getLanguage(): Language {
  return currentLanguage;
}

/** A message in the current language. Parameters are checked against the catalog. */
export function t<K extends MessageKey>(key: K, ...args: MessageArgs<K>): string {
  return message(currentLanguage, key, ...args);
}

/** A message in `language`. Parameters are checked against the catalog. */
function message<K extends MessageKey>(
  language: Language,
  key: K,
  ...args: MessageArgs<K>
): string {
  // eslint-disable-next-line local/no-type-assertion -- tsc cannot correlate a generic key with its message signature; Catalog maps each key to the MessageArgs<K> function.
  const entry = catalog(language)[key] as (...params: MessageArgs<K>) => string;
  return entry(...args);
}

