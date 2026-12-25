import { t } from './i18n/index.js';

/**
 * A field the API sent in a format the CLI does not know (#497). It is shown as unknown and never
 * becomes false, empty or a guess: a type that carries it makes tsc ask what to do with it. The
 * private field keeps any other object from passing for it.
 */
export class UnknownValue {
  readonly #unknown = 'unknown';

  /** `--json` prints "unknown" in any language, the word `status` already uses. */
  toJSON(): string {
    return this.#unknown;
  }

  toString(): string {
    return t('statusUnknown');
  }
}

export const UNKNOWN = new UnknownValue();

/** T as a read answers it: any field may be unknown. */
export type Decoded<T> = { [K in keyof T]: T[K] | UnknownValue };

/** `map` over a known value; an unknown one stays unknown. */
export function whenKnown<V, R>(value: V | UnknownValue, map: (known: V) => R): R | UnknownValue {
  return value instanceof UnknownValue ? value : map(value);
}
