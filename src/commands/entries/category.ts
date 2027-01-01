import { t } from '../../lib/i18n/index.js';
import { fetchCategories } from '../../lib/api.js';
import { checkReference, resolveReferenceOrThrow } from '../../lib/reference.js';
import type { ReadCategory } from '../../lib/api/registry-contract.js';

/** A reader of the Category catalog. */
export type CategoryCatalog = () => Promise<readonly ReadCategory[]>;

/** The Category catalog, fetched at most once per returned reader and only when asked for. */
export function categoryCatalog(): CategoryCatalog {
  let loaded: Promise<readonly ReadCategory[]> | null = null;
  return () => {
    loaded ??= fetchCategories().then((response) => response.items);
    return loaded;
  };
}

/**
 * The category an entry is created or updated with. The web app offers only active categories in the
 * entry form, so the reference is a `write` (src/lib/reference.ts): an inactive, unknown or ambiguous
 * one exits with the message every command uses.
 */
export async function resolveEntryCategory(input: string): Promise<ReadCategory> {
  return resolveReferenceOrThrow('categories', input, 'write');
}

/** The category with `id` from the catalog, or null when the catalog does not list it. */
export async function findCategory(id: number, catalog: CategoryCatalog = categoryCatalog()): Promise<ReadCategory | null> {
  return (await catalog()).find((item) => item.id === id) ?? null;
}

/**
 * `resolveEntryCategory` without exiting: the category, or the message it would exit with.
 * `catalog` lets a caller checking several categories read the list once.
 */
export async function checkEntryCategory(
  input: string,
  catalog: CategoryCatalog = categoryCatalog(),
): Promise<{ record: ReadCategory } | { error: string }> {
  return checkReference('categories', input, await catalog(), 'write');
}

/** How the entry-type messages name each type: `d` is "an expense". */
const TYPE_WORDS: Record<ReadCategory['tipo'], () => string> = {
  d: () => t('categoryTypeExpense'),
  r: () => t('categoryTypeIncome'),
  t: () => t('categoryTypeTransfer'),
};

/**
 * The refusal for a category of another type:
 * `Category "Alimentação" (10) is an expense, but the entry type is income. The
 * web app only offers categories …` The web app's picker lists only categories
 * of the entry's type (md.js, filterCats) and changing the type clears the
 * category (changeTipo), so a mismatched pair never reaches the API there.
 */
export function describeCategoryTypeMismatch(category: ReadCategory, tipo: ReadCategory['tipo']): string {
  return t(
    'errorCategoryEntryTypeMismatch',
    category.nome,
    category.id,
    TYPE_WORDS[category.tipo](),
    TYPE_WORDS[tipo]()
  );
}
