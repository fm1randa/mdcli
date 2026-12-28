import chalk from 'chalk';
import { calendarDay } from '../dates.js';
import { t } from '../i18n/index.js';
import { asRecord } from '../payload.js';
import { UNKNOWN, type Decoded } from '../unknown-value.js';

// The format of an API answer, checked where it enters (#497). One contract per endpoint names every
// field its type in src/types names, so tsc fails when the two disagree. A field no contract names is
// not a mismatch: the API sends more than the CLI models, and an update sends it back untouched.

interface Mismatch {
  /** The field, with the way into it: `agenda.quantidade`, `tags[0]`. */
  field: string;
  expected: string;
  received: string;
}

type Mismatches = (value: unknown, field: string) => Mismatch[];

/**
 * Accepts the values of V, and only them. The class stays in this file and its private field keeps any
 * other object from passing for it: a handwritten check that finds nothing would give any value the type
 * V, a brand included, with no cast (JAR-053). `type` exists only for tsc.
 */
class Check<V> {
  declare readonly type?: V;
  readonly #mismatches: Mismatches;

  constructor(mismatches: Mismatches) {
    this.#mismatches = mismatches;
  }

  mismatches(value: unknown, field: string): Mismatch[] {
    return this.#mismatches(value, field);
  }
}

/** One check per field of T, optional ones included. */
export type Contract<T> = { readonly [K in keyof Required<T>]: Check<T[K]> };

const RECEIVED_LIMIT = 60;

function describeReceived(value: unknown): string {
  if (value === undefined) return t('contractReceivedNothing');
  const text = JSON.stringify(value);
  return text.length > RECEIVED_LIMIT ? `${text.slice(0, RECEIVED_LIMIT)}...` : text;
}

const mismatch = (field: string, expected: string, value: unknown): Mismatch[] => [{ field, expected, received: describeReceived(value) }];

function scalar<V>(accepts: (value: unknown) => value is V, expected: () => string): Check<V> {
  return new Check((value, field) => (accepts(value) ? [] : mismatch(field, expected(), value)));
}

export const number = scalar((value) => typeof value === 'number', () => t('contractNumber'));
export const text = scalar((value) => typeof value === 'string', () => t('contractText'));
/** For what the caller narrows itself: V is unknown, so it gives nothing a type. */
export const anything = new Check<unknown>(() => []);
export const flag = scalar((value) => typeof value === 'boolean', () => 'true/false');
/** `YYYY-MM-DD`, with or without a time. */
export const date = scalar((value): value is string => calendarDay(value) !== null, () => t('contractDate'));

export function oneOf<const V extends string>(...values: readonly V[]): Check<V> {
  return scalar((value): value is V => values.some((known) => known === value), () => t('contractOneOf', values.join(', ')));
}

export function either<A, B>(first: Check<A>, second: Check<B>): Check<A | B> {
  return new Check((value, field) => {
    const missed = first.mismatches(value, field);
    return missed.length === 0 ? missed : second.mismatches(value, field);
  });
}

export function optional<V>(check: Check<V>): Check<V | undefined> {
  return new Check((value, field) => (value === undefined ? [] : check.mismatches(value, field)));
}

export function nullable<V>(check: Check<V>): Check<V | null> {
  return new Check((value, field) => (value === null ? [] : check.mismatches(value, field)));
}

export function listOf<V>(item: Check<V>): Check<V[]> {
  return new Check((value, field) =>
    Array.isArray(value)
      ? value.flatMap((entry: unknown, index) => item.mismatches(entry, `${field}[${index}]`))
      : mismatch(field, t('contractList'), value));
}

export function object<T>(contract: Contract<T>): Check<T> {
  return new Check((value, field) => {
    const record = asRecord(value);
    return record === null ? mismatch(field, t('contractObject'), value) : recordMismatches(contract, record, `${field}.`);
  });
}

function recordMismatches<T>(contract: Contract<T>, record: Record<string, unknown>, prefix = ''): Mismatch[] {
  const found: Mismatch[] = [];
  for (const key in contract) found.push(...contract[key].mismatches(record[key], `${prefix}${key}`));
  return found;
}

function meets<T>(contract: Contract<T>, value: unknown): value is T {
  const record = asRecord(value);
  return record !== null && recordMismatches(contract, record).length === 0;
}

const lines = (found: readonly Mismatch[]): string =>
  found.map(({ field, expected, received }) => `  ${t('contractMismatch', field, expected, received)}`).join('\n');

/** The answer a write is built from, or one the command cannot go on without: a mismatch throws. `where` names a record of a list. */
export function decodeOrFail<T>(contract: Contract<T>, body: unknown, context: string, where = ''): T {
  if (meets(contract, body)) return body;
  const record = asRecord(body);
  if (record === null) throw new Error(t('errorApiUnexpectedBody', context));
  throw new Error(t('errorContract', context, lines(recordMismatches(contract, record, where))));
}

/** The answer a read shows: a mismatched field is unknown, and stderr says why. */
export function decodeToShow<T>(contract: Contract<T>, body: unknown, context: string, where = ''): Decoded<T> {
  const record = asRecord(body);
  if (record === null) throw new Error(t('errorApiUnexpectedBody', context));
  const decoded = { ...record };
  const found: Mismatch[] = [];
  for (const key in contract) {
    const missed = contract[key].mismatches(record[key], `${where}${key}`);
    if (missed.length > 0) decoded[key] = UNKNOWN;
    found.push(...missed);
  }
  if (found.length > 0) console.error(chalk.yellow('⚠'), t('warningContract', context, lines(found)));
  // eslint-disable-next-line local/no-generic-cast, local/no-type-assertion -- the loop above checked every field of T and replaced the ones that failed; tsc cannot follow a loop over the keys of a generic.
  return decoded as Decoded<T>;
}
