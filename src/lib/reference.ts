import { getAliases } from './aliases.js';
import { fetchAccounts, fetchCategories, fetchTags } from './api.js';
import { t } from './i18n/index.js';
import { parseId } from '../utils/parse.js';
import type { AliasType } from '../types/index.js';
import type { ReadAccount, ReadCategory, ReadTag } from './api/registry-contract.js';

/**
 * The one place a registry record (Account, Category, Tag) is found from what the user typed: an ID,
 * an Alias or a name, in that order, always against the live registry (#393). Every command resolves
 * through here, so the edge cases (a name with two owners, an inactive record, an unknown ID) have one
 * answer and one message.
 */

/** The record each registry holds. */
export interface RegistryRecord {
  accounts: ReadAccount;
  categories: ReadCategory;
  tags: ReadTag;
}

/**
 * What the reference is for. `write`: the record goes into something the CLI saves, where the web app
 * offers only active records (its selectors list `status !== false`), so an inactive one is refused.
 * `read`: a filter or the target of a read, where old entries keep inactive records, so it is accepted.
 */
export type ReferenceUse = 'read' | 'write';

/** The outcome of resolving a reference. */
export type Reference<R> =
  | { kind: 'resolved'; record: R }
  | { kind: 'inactive'; record: R }
  | { kind: 'ambiguous'; ids: number[] }
  | { kind: 'unknown' };

type Refused<R> = Exclude<Reference<R>, { kind: 'resolved' }>;

/** The form a name is matched by: case-insensitive. */
function nameKey(name: string): string {
  return name.toLowerCase();
}

/** Two names that match, the way a reference by name matches them. */
export function sameName(a: string, b: string): boolean {
  return nameKey(a) === nameKey(b);
}

/** The records of `registry` named `name`, the way a reference by name finds them. */
export function recordsNamed<R extends { nome: string }>(registry: readonly R[], name: string): R[] {
  return registry.filter((record) => sameName(record.nome, name));
}

/**
 * Whether a write may use the record: offered by the web app's selectors (mdwSelect lists
 * `status !== false`), the same test for every registry. A closed Account that is still enabled passes.
 */
export function isActiveRecord(record: { status?: boolean }): boolean {
  return record.status !== false;
}

const READERS: { [T in AliasType]: () => Promise<readonly RegistryRecord[T][]> } = {
  accounts: async () => (await fetchAccounts()).items,
  categories: async () => (await fetchCategories()).items,
  tags: () => fetchTags(),
};

/** How the messages name each registry, and the command that lists it. */
const ENTITIES: Record<AliasType, () => string> = {
  accounts: () => t('aliasEntityAccount'),
  categories: () => t('aliasEntityCategory'),
  tags: () => t('aliasEntityTag'),
};

/** The live registry of `type`. */
function readRegistry<T extends AliasType>(type: T): Promise<readonly RegistryRecord[T][]> {
  return READERS[type]();
}

/** The live registry of `type`, read on the first call and only then, so a batch that names nothing reads nothing. */
export function lazyRegistry<T extends AliasType>(type: T): () => Promise<readonly RegistryRecord[T][]> {
  let registry: Promise<readonly RegistryRecord[T][]> | null = null;
  return () => (registry ??= readRegistry(type));
}

/**
 * The record `input` names in `registry`. An ID or an Alias names one exact record, never swapped for
 * a namesake. A name prefers the active records: one is the record, several are ambiguous; with no
 * active one, a read falls back to the inactive ones under the same rule. A `write` refuses an
 * inactive record however it was named; an ID or Alias the registry does not list is unknown.
 */
export function resolveReference<T extends AliasType>(
  type: T,
  input: string,
  registry: readonly RegistryRecord[T][],
  use: ReferenceUse,
): Reference<RegistryRecord[T]> {
  const id = parseId(input) ?? getAliases(type).find((alias) => alias.name === input)?.id;
  if (id !== undefined) {
    const record = registry.find((item) => item.id === id);
    if (record === undefined) return { kind: 'unknown' };
    return use === 'write' && !isActiveRecord(record) ? { kind: 'inactive', record } : { kind: 'resolved', record };
  }
  const named = recordsNamed(registry, input);
  const active = named.filter(isActiveRecord);
  const candidates = active.length > 0 || use === 'write' ? active : named;
  if (candidates.length > 1) return { kind: 'ambiguous', ids: candidates.map((record) => record.id) };
  const [record] = candidates;
  if (record !== undefined) return { kind: 'resolved', record };
  const [inactive] = named;
  return inactive === undefined ? { kind: 'unknown' } : { kind: 'inactive', record: inactive };
}

/** The one message for each refusal, naming the command that lists the registry. */
function referenceError<T extends AliasType>(type: T, input: string, reference: Refused<RegistryRecord[T]>): string {
  switch (reference.kind) {
    case 'unknown':
      return t('errorReferenceUnknown', ENTITIES[type](), `"${input}"`, type);
    case 'ambiguous':
      return t('errorReferenceAmbiguous', ENTITIES[type](), input, reference.ids.join(', '), type);
    case 'inactive':
      return inactiveRecordError(type, reference.record);
  }
}

/** Why an inactive record is refused for a write; also for a write that checks it later (`entries update -a`). */
export function inactiveRecordError<T extends AliasType>(type: T, record: RegistryRecord[T]): string {
  return t('errorReferenceInactive', ENTITIES[type](), record.nome, record.id, type);
}

/** `resolveReference`, as the record or the message it is refused with. */
export function checkReference<T extends AliasType>(
  type: T,
  input: string,
  registry: readonly RegistryRecord[T][],
  use: ReferenceUse,
): { record: RegistryRecord[T] } | { error: string } {
  const reference = resolveReference(type, input, registry, use);
  return reference.kind === 'resolved' ? { record: reference.record } : { error: referenceError(type, input, reference) };
}

/**
 * The record `input` names, or throw an Error with why it is refused; the command's action() reports it
 * and exits 1. Reads the registry unless given.
 */
export async function resolveReferenceOrThrow<T extends AliasType>(
  type: T,
  input: string,
  use: ReferenceUse,
  registry?: readonly RegistryRecord[T][],
): Promise<RegistryRecord[T]> {
  const checked = checkReference(type, input, registry ?? (await readRegistry(type)), use);
  if ('record' in checked) return checked.record;
  // The message is the catalog text referenceError chose.
  const { error } = checked;
  throw new Error(error);
}

/**
 * The records a comma-separated list names, in order. Throws an Error naming every unknown one at once,
 * or on the first ambiguous or inactive one. Reads the registry unless given.
 */
export async function resolveReferenceListOrThrow<T extends AliasType>(
  type: T,
  input: string,
  use: ReferenceUse,
  registry?: readonly RegistryRecord[T][],
): Promise<RegistryRecord[T][]> {
  const items = registry ?? (await readRegistry(type));
  const records: RegistryRecord[T][] = [];
  const unknown: string[] = [];
  for (const part of input.split(',').map((s) => s.trim())) {
    const reference = resolveReference(type, part, items, use);
    if (reference.kind === 'resolved') records.push(reference.record);
    else if (reference.kind === 'unknown') unknown.push(part);
    else {
      // The message is the catalog text referenceError chose.
      const message = referenceError(type, part, reference);
      throw new Error(message);
    }
  }
  if (unknown.length > 0) {
    throw new Error(t('errorReferenceUnknown', ENTITIES[type](), unknown.map((part) => `"${part}"`).join(', '), type));
  }
  return records;
}
