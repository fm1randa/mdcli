import { createRequire } from 'node:module';

/**
 * Loads a module synchronously, on demand, as `parentUrl` would `require` it,
 * so a relative `specifier` resolves next to the caller. A call site passes
 * its own `import.meta.url` and names the shape it expects in `T`.
 *
 * The callers load data that must stay off the startup path and must stay
 * synchronous: one i18n catalog of the two, and cli-table3 only when a table
 * is printed. A static import would load them on every run, and `import()`
 * would make `t()` and `newTable()` async.
 */
export function requireModule<T>(parentUrl: string, specifier: string): T {
  // eslint-disable-next-line local/no-type-assertion -- require is untyped; every caller loads a module this repository ships or depends on, under the type its own import or test pins.
  return createRequire(parentUrl)(specifier) as T;
}
