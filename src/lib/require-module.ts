import { createRequire } from 'node:module';
import type TableConstructor from 'cli-table3';
import type { Catalog } from './i18n/types.js';

/**
 * Every module `requireModule` may load, keyed by its specifier relative to
 * this file, with the part of it the callers read. A specifier outside this
 * map does not compile, so `node:child_process` or `bun` cannot be loaded here
 * past the spawn rules (`test/require-module.typecheck.ts`), and
 * `no-restricted-imports` keeps `createRequire` out of the rest of `src/**`
 * and `bin/**` (JAR-031).
 */
interface LazyModules {
  './i18n/pt-BR.js': { ptBRCatalog: Catalog };
  './i18n/en.js': { enCatalog: Catalog };
  'cli-table3': TableConstructor;
}

const lazyRequire = createRequire(import.meta.url);

/** What `require` returned, typed as what it is: unchecked. */
function load(specifier: keyof LazyModules): unknown {
  return lazyRequire(specifier);
}

/** A catalog maps each message key to its text, or to a function that builds it. */
function isCatalog(value: unknown): value is Catalog {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((message: unknown) => typeof message === 'string' || typeof message === 'function');
}

/** cli-table3 exports its `Table` class as the whole module. */
function isTableConstructor(value: unknown): value is TableConstructor {
  return typeof value === 'function';
}

/**
 * A module whose shape is not the one its loader checks means a broken
 * install. The message cannot come from the catalogs, which may be the module
 * that failed, so the error names the specifier as its cause.
 */
function brokenModule(specifier: keyof LazyModules): never {
  throw new Error(undefined, { cause: specifier });
}

/** Each loader narrows what `require` returned to the type its entry names. */
const LOADERS: { [Specifier in keyof LazyModules]: () => LazyModules[Specifier] } = {
  './i18n/pt-BR.js': () => {
    const loaded = load('./i18n/pt-BR.js');
    if (typeof loaded === 'object' && loaded !== null && 'ptBRCatalog' in loaded && isCatalog(loaded.ptBRCatalog)) {
      return { ptBRCatalog: loaded.ptBRCatalog };
    }
    return brokenModule('./i18n/pt-BR.js');
  },
  './i18n/en.js': () => {
    const loaded = load('./i18n/en.js');
    if (typeof loaded === 'object' && loaded !== null && 'enCatalog' in loaded && isCatalog(loaded.enCatalog)) {
      return { enCatalog: loaded.enCatalog };
    }
    return brokenModule('./i18n/en.js');
  },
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
