import { createRequire } from 'node:module';

/**
 * Every module `requireModule` may load, keyed by its specifier relative to
 * this file, with the type its own import would give. A specifier outside
 * this map does not compile, so `node:child_process` or `bun` cannot be
 * loaded here past the spawn rules (`test/require-module.typecheck.ts`).
 */
interface LazyModules {
  './i18n/pt-BR.js': typeof import('./i18n/pt-BR.js');
  './i18n/en.js': typeof import('./i18n/en.js');
  'cli-table3': typeof import('cli-table3');
}

const lazyRequire = createRequire(import.meta.url);

/**
 * Loads a module of `LazyModules` synchronously, on demand.
 *
 * The callers load data that must stay off the startup path and must stay
 * synchronous: one i18n catalog of the two, and cli-table3 only when a table
 * is printed. A static import would load them on every run, and `import()`
 * would make `t()` and `newTable()` async.
 */
export function requireModule<Specifier extends keyof LazyModules>(specifier: Specifier): LazyModules[Specifier] {
  // eslint-disable-next-line local/no-type-assertion -- require is untyped; LazyModules pins each specifier to its own import's type, resolved from this same file.
  return lazyRequire(specifier) as LazyModules[Specifier];
}
