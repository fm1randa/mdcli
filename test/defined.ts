/**
 * `value`, narrowed to a present one, or a throw that names what was missing.
 * `expect(value).toBeDefined()` does not narrow the type, and a `!` after it
 * turns a missing value into a TypeError that names nothing (#489).
 */
export function defined<T>(value: T, what: string): NonNullable<T> {
  if (value === undefined || value === null) throw new Error(`${what} is missing`);
  return value;
}
