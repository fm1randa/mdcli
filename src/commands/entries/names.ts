import { fetchAccounts, fetchCategories, fetchTags } from '../../lib/api.js';
import type { NormalizedEntry } from '../../types/index.js';
import type { ReadAccount } from '../../lib/api/registry-contract.js';
import { loadGoalNames } from '../../lib/savings-goals.js';
import { loadAccountSymbol } from '../../lib/currencies.js';
import { UnknownValue, whenKnown, type Decoded } from '../../lib/unknown-value.js';
import { UNLISTED_SYMBOL } from '../../utils/currency.js';

export interface Names {
  accounts: Map<number, string>;
  categories: Map<number, string>;
  /** The parent category ID of each subcategory. */
  categoryParents: Map<number, number>;
  tags: Map<number, string>;
}

/** Account, category and (optionally) tag names, for human-readable output. `accounts`: the accounts when the caller already read them. */
export async function loadNames(options: { tags?: boolean; accounts?: ReadAccount[] } = {}): Promise<Names> {
  const [accounts, categories, tags] = await Promise.all([
    options.accounts ?? fetchAccounts().then((response) => response.items),
    fetchCategories(),
    options.tags ? fetchTags() : Promise.resolve([]),
  ]);
  return {
    accounts: new Map(accounts.map((a) => [a.id, a.nome])),
    categories: new Map(categories.items.map((c) => [c.id, c.nome])),
    categoryParents: new Map(categories.items.flatMap((c) => (c.pai ? [[c.id, c.pai]] : []))),
    tags: new Map(tags.map((t) => [t.id, t.nome])),
  };
}

/** The name for an ID, or the ID itself when the name is unknown. */
export function nameOf(map: Map<number, string> | undefined, id: number): string | number {
  return map?.get(id) ?? id;
}

export function tagNames(names: Names, ids: number[]): string[] {
  return ids.map((id) => String(nameOf(names.tags, id)));
}

/** The savings goal names, read only when some entry carries a goal. */
export async function loadGoalNamesFor(entries: readonly Pick<Decoded<NormalizedEntry>, 'savingsGoalId'>[]): Promise<Map<number, string>> {
  return entries.some((entry) => typeof entry.savingsGoalId === 'number') ? loadGoalNames() : new Map();
}

/** The entry with `savingsGoalName`: its goal's name, null without a goal or when the goal is gone. */
export function withGoalName<E extends Pick<Decoded<NormalizedEntry>, 'savingsGoalId'>>(entry: E, goals: Map<number, string>): E & { savingsGoalName: string | null | UnknownValue } {
  return { ...entry, savingsGoalName: whenKnown(entry.savingsGoalId, (id) => (id == null ? null : goals.get(id) ?? null)) };
}

/** The currency symbol of an entry's account; without a known account the value shows alone. */
export async function entrySymbol(accountId: number | UnknownValue, accounts?: ReadAccount[]): Promise<string> {
  return accountId instanceof UnknownValue ? UNLISTED_SYMBOL : loadAccountSymbol(accountId, accounts);
}
