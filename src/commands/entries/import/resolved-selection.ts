import type { ReadCategory, ReadAccount } from '../../../lib/api/registry-contract.js';
import type { CategoryCatalog } from '../category.js';
import type { ImportPlanItem } from './document.js';
import { selectionCategories } from './selection.js';
import { selectionTags } from './tags.js';
import { selectionTransferAccounts } from './transfer.js';

/**
 * A plan item whose identifiers are resolved against the registries. `planSelection` reads only
 * these, so a plan cannot be made from an item whose category, transfer Account or tag was refused.
 */
export interface ResolvedPlanItem extends Omit<ImportPlanItem, 'category' | 'transferAccount' | 'tags'> {
  category: ReadCategory | null;
  /** The other Account of the transfer, read only on an `import`; the list writes the rule's account on every transfer row. */
  transferAccount: ReadAccount | null;
  /** Tag ids, each once (two identifiers of one tag send it once); null keeps the suggestion. */
  tags: number[] | null;
}

/**
 * The selection resolved: the items whose every identifier resolved, and one problem per item and
 * identifier refused. `planSelection` fails with these problems before its own, so a refused item is
 * never planned without them, whatever the caller checked first.
 */
export interface ResolvedSelection {
  items: ResolvedPlanItem[];
  problems: string[];
  /** Each distinct category the items name. */
  categories: ReadCategory[];
}

interface References {
  categories: ReadonlyMap<string, ReadCategory>;
  transferAccounts: ReadonlyMap<string, ReadAccount>;
  tags: ReadonlyMap<string, number>;
}

/** Resolves the categories, transfer Accounts and tags of the selection (`--plan` and `--edit`). */
export async function resolveSelection(
  items: readonly ImportPlanItem[],
  accountId: number,
  catalog?: CategoryCatalog,
): Promise<ResolvedSelection> {
  const { categories, problems: categoryProblems } = await selectionCategories(items, catalog);
  const { transferAccounts, problems: accountProblems } = await selectionTransferAccounts(items, accountId);
  const { tags, problems: tagProblems } = await selectionTags(items);
  const references: References = { categories, transferAccounts, tags };
  return {
    items: items.flatMap((item) => resolveItem(item, references) ?? []),
    problems: [...categoryProblems, ...accountProblems, ...tagProblems],
    categories: [...categories.values()],
  };
}

/** The item with its identifiers resolved, or null when one was refused (its problem is already reported). */
function resolveItem(item: ImportPlanItem, references: References): ResolvedPlanItem | null {
  const category = item.category === null ? null : references.categories.get(item.category);
  const transferAccount = item.action !== 'import' || item.transferAccount === null
    ? null
    : references.transferAccounts.get(item.transferAccount);
  if (category === undefined || transferAccount === undefined) return null;
  let tags: number[] | null = null;
  if (item.tags !== null) {
    tags = [];
    for (const input of item.tags) {
      const id = references.tags.get(input);
      if (id === undefined) return null;
      if (!tags.includes(id)) tags.push(id);
    }
  }
  return { ...item, category, transferAccount, tags };
}
