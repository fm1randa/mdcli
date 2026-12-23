import { createRequire } from 'node:module';
import type TableConstructor from 'cli-table3';
import type { Catalog } from './i18n/types.js';

/**
 * Every module `requireModule` may load, keyed by its specifier relative to
 * this file, with what its loader hands to the callers. A specifier outside this
 * map does not compile, so `node:child_process` or `bun` cannot be loaded here
 * past the spawn rules (`test/require-module.typecheck.ts`), and
 * `no-restricted-imports` keeps `createRequire` out of the rest of `src/**`
 * and `bin/**` (JAR-031).
 */
interface LazyModules {
  './i18n/pt-BR.js': Catalog;
  './i18n/en.js': Catalog;
  'cli-table3': TableConstructor;
}

const lazyRequire = createRequire(import.meta.url);

/** What `require` returned, typed as what it is: unchecked. */
function load(specifier: keyof LazyModules): unknown {
  return lazyRequire(specifier);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A catalog maps each message key to its text, or to a function that builds it. */
function isCatalog(value: unknown): value is Catalog {
  return isRecord(value) && Object.values(value).every((message) => typeof message === 'string' || typeof message === 'function');
}

/** cli-table3 exports its `Table` class as the whole module. */
function isTableConstructor(value: unknown): value is TableConstructor {
  return typeof value === 'function';
}

/**
 * The one message written outside the catalogs, in both languages: the module
 * that failed may be the catalog itself. `local/no-raw-error-message` accepts
 * it by name, only in this file.
 */
function brokenInstallText(specifier: keyof LazyModules): string {
  return `Instalação do mdcli danificada (${specifier}). Reinstale o mdcli. / Broken mdcli installation (${specifier}). Reinstall mdcli.`;
}

/** A module whose shape is not the one its loader checks means a broken install. */
function brokenModule(specifier: keyof LazyModules): never {
  throw new Error(brokenInstallText(specifier), { cause: specifier });
}

/** The loader of one language: its catalog is the named export `exportName`. */
function catalogLoader(
  specifier: './i18n/pt-BR.js' | './i18n/en.js',
  exportName: 'ptBRCatalog' | 'enCatalog',
): () => Catalog {
  return () => {
    const loaded = load(specifier);
    const catalog = isRecord(loaded) ? loaded[exportName] : undefined;
    return isCatalog(catalog) ? catalog : brokenModule(specifier);
  };
}

/** Each loader narrows what `require` returned to the type its entry names. */
const LOADERS: { [Specifier in keyof LazyModules]: () => LazyModules[Specifier] } = {
  './i18n/pt-BR.js': catalogLoader('./i18n/pt-BR.js', 'ptBRCatalog'),
  './i18n/en.js': catalogLoader('./i18n/en.js', 'enCatalog'),
  'cli-table3': () => {
    const loaded = load('cli-table3');
    return isTableConstructor(loaded) ? loaded : brokenModule('cli-table3');
  },
};

/**
 * Loads a module of `LazyModules` synchronously, on demand.
 *
 * The callers load data that must stay off the startup path and must stay
 * synchronous: one i18n catalog of the two, and cli-table3 only when a table
 * is printed. A static import would load them on every run, and `import()`
 * would make `t()` and `newTable()` async.
 */
export function requireModule<Specifier extends keyof LazyModules>(specifier: Specifier): LazyModules[Specifier] {
  return LOADERS[specifier]();
}
