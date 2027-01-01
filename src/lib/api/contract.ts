import chalk from 'chalk';
import { calendarDay } from '../dates.js';
import { t } from '../i18n/index.js';
import { asRecord } from '../payload.js';
import type { WithNulls } from '../../types/index.js';
import { UnknownValue, type Decoded } from '../unknown-value.js';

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

const accepts = <V>(check: Check<V>, value: unknown): value is V => check.mismatches(value, '').length === 0;

/**
 * `record` without the optional fields it sends as null: the real API sends null where the type says
 * the field may be missing (#522), and that is an absence, not another format.
 */
function withoutNulls<T>(contract: Contract<T>, record: Record<string, unknown>): Record<string, unknown> {
  const kept = { ...record };
  for (const key in contract) {
    if (kept[key] === null && !accepts(contract[key], null) && accepts(contract[key], undefined)) delete kept[key];
  }
  return kept;
}

/** Whether `value` meets the contract, apart from the nulls, which stay so that an update sends them back. */
function meetsWithNulls<T>(contract: Contract<T>, value: unknown): value is WithNulls<T> {
  const record = asRecord(value);
  return record !== null && meets(contract, withoutNulls(contract, record));
}

const lines = (found: readonly Mismatch[]): string =>
  found.map(({ field, expected, received }) => `  ${t('contractMismatch', field, expected, received)}`).join('\n');

/** An answer in a format the command cannot go on with. `fields` is the part of the message that names them. */
export class ContractError extends Error {
  constructor(message: string, readonly fields: string) {
    super(message);
  }
}

function refuse(context: string, found: readonly Mismatch[]): never {
  const fields = lines(found);
  throw new ContractError(t('errorContract', context, fields), fields);
}

function refuseBody(context: string): never {
  const message = t('errorApiUnexpectedBody', context);
  throw new ContractError(message, message);
}

/** The answer a write is built from, or one the command cannot go on without: a mismatch throws. `where` names a record of a list. */
export function decodeOrFail<T>(contract: Contract<T>, body: unknown, context: string, where = ''): T {
  if (meets(contract, body)) return body;
  const record = asRecord(body);
  if (record === null) refuseBody(context);
  refuse(context, recordMismatches(contract, record, where));
}

/** The mismatches of each field that has some. */
type FieldMismatches = Map<string, Mismatch[]>;

function unknownFields<T>(contract: Contract<T>, record: Record<string, unknown>, context: string, where: string): { decoded: Decoded<T>; found: FieldMismatches } {
  const decoded = { ...record };
  const found: FieldMismatches = new Map();
  for (const key in contract) {
    const missed = contract[key].mismatches(record[key], `${where}${key}`);
    if (missed.length === 0) continue;
    decoded[key] = new UnknownValue(() => t('errorContract', context, lines(missed)));
    found.set(key, missed);
  }
  // eslint-disable-next-line local/no-generic-cast, local/no-type-assertion -- the loop above checked every field of T and replaced the ones that failed; tsc cannot follow a loop over the keys of a generic.
  return { decoded: decoded as Decoded<T>, found };
}

function warn(context: string, found: FieldMismatches): void {
  if (found.size > 0) console.error(chalk.yellow('⚠'), t('warningContract', context, lines([...found.values()].flat())));
}

/** The answer a read shows: a mismatched field is unknown, and stderr says why. */
export function decodeToShow<T>(contract: Contract<T>, body: unknown, context: string, where = ''): Decoded<T> {
  const record = asRecord(body);
  if (record === null) refuseBody(context);
  const { decoded, found } = unknownFields(contract, record, context, where);
  warn(context, found);
  return decoded;
}

function listBody(body: unknown, context: string): unknown[] {
  if (!Array.isArray(body)) refuseBody(context);
  const records: unknown[] = body;
  return records;
}

/** Names a record of a list in a message: by its id, or by its place without one. */
function whereIs(record: unknown, index: number): string {
  const id = asRecord(record)?.id;
  return typeof id === 'number' ? `[id=${id}].` : `[${index}].`;
}

/**
 * The records of a list. `needed` holds the fields that find, filter or add up a record: one in another
 * format stops the command, since leaving the record out would be a silent wrong answer. A field of
 * `shown` is unknown, with one warning for the list that names the first record of each field; a
 * command that decides something by it asks `knownOrFail`.
 */
export function decodeRecords<N, S>(needed: Contract<N>, shown: Contract<S>, body: unknown, context: string): (N & Decoded<S>)[] {
  const warned: FieldMismatches = new Map();
  const records = listBody(body, context).map((item, index) => {
    const where = whereIs(item, index);
    const record = asRecord(item);
    if (record === null) refuseBody(context);
    const sent = withoutNulls(shown, withoutNulls(needed, record));
    const known = decodeOrFail(needed, sent, context, where);
    const { decoded, found } = unknownFields(shown, sent, context, where);
    for (const [key, missed] of found) if (!warned.has(key)) warned.set(key, missed);
    return { ...known, ...decoded };
  });
  warn(context, warned);
  return records;
}

/**
 * The record of a list with `id`, to save again; undefined when none has it. The other records do not
 * reach the request, so their format does not stop it, unless one without a readable id could be the record.
 */
export function decodeRecordToUpdate<T>(contract: Contract<T>, body: unknown, id: number, context: string): WithNulls<T> | undefined {
  const records = listBody(body, context);
  const found = records.findIndex((record) => asRecord(record)?.id === id);
  const index = found >= 0 ? found : records.findIndex((record) => typeof asRecord(record)?.id !== 'number');
  if (index < 0) return undefined;
  const record = records[index];
  return meetsWithNulls(contract, record) ? record : decodeOrFail(contract, record, context, whereIs(record, index));
}

/** An answer that is one value, not a record; `name` is what the message calls it. */
export function decodeValue<V>(check: Check<V>, body: unknown, context: string, name: string): V {
  if (accepts(check, body)) return body;
  refuse(context, check.mismatches(body, name));
}
