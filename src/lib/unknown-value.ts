import { t } from './i18n/index.js';

/**
 * A field the API sent in a format the CLI does not know (#497). It is shown as unknown and never
 * becomes false, empty or a guess: a type that carries it makes tsc ask what to do with it. The
 * private field keeps any other object from passing for it.
 */
export class UnknownValue {
  readonly #unknown = 'unknown';
  readonly #refusal: () => string;

  /** `refusal`: what a command that cannot go on without the value stops with. */
  constructor(refusal: () => string) {
    this.#refusal = refusal;
  }

  get refusal(): string {
    return this.#refusal();
  }

  /** `--json` prints "unknown" in any language, the word `status` already uses. */
  toJSON(): string {
    return this.#unknown;
  }

  toString(): string {
    return t('statusUnknown');
  }
}

/** For a value worked out from an unknown one; a field of an answer carries its own refusal. */
export const UNKNOWN = new UnknownValue(() => t('statusUnknown'));

/** T as a read answers it: any field may be unknown. */
export type Decoded<T> = { [K in keyof T]: T[K] | UnknownValue };

/** `map` over a known value; an unknown one stays unknown. */
export function whenKnown<V, R>(value: V | UnknownValue, map: (known: V) => R): R | UnknownValue {
  return value instanceof UnknownValue ? value : map(value);
}

/** The value a write, a filter or a sum is built from: an unknown one stops the command, naming field, expected and received. */
export function knownOrFail<V>(value: V | UnknownValue): V {
  if (!(value instanceof UnknownValue)) return value;
  const { refusal } = value;
  throw new Error(refusal);
}
