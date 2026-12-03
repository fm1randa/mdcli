import { checkReference, readRegistry, type RegistryRecord } from '../../../lib/reference.js';
import { t } from '../../../lib/i18n/index.js';
import { findTransferCategory, transferAccountsProblem } from '../create-transfer.js';
import type { CategoryCatalog } from '../category.js';
import type { ImportDocument, ImportSelectionItem } from './document.js';
import { resolveEach, type Resolution } from './resolve-each.js';

/**
 * A row the rule makes a transfer (it names `contaT`) takes a transfer category: the web replaces a
 * suggestion of another tipo, or none, by the default transfer category, `findTransferCategory` (mdb.js 20842-20844, 21282).
 */
export async function fillTransferCategories(document: ImportDocument, catalog: CategoryCatalog): Promise<void> {
  const rows = document.transactions.filter((row) => row.transferAccount !== null);
  if (rows.length === 0) return;
  const categories = await catalog();
  const fallback = findTransferCategory(categories);
  if (fallback === null) return;
  for (const row of rows) {
    const suggested = categories.find((category) => category.id === row.suggestedCategory?.id);
    if (suggested?.tipo === 't') continue;
    row.suggestedCategory = { id: fallback.id, name: null, source: 'transfer' };
    row.category = String(fallback.id);
  }
}

/**
 * Each distinct `transferAccount` of the selection, by the identifier written in it, resolved to the
 * other Account of the transfer, and one problem per item whose Account is refused: unknown, the
 * imported Account itself, or a pair `entries create -T transfer` also refuses (card, currency).
 */
export async function selectionTransferAccounts(
  items: readonly Pick<ImportSelectionItem, 'id' | 'action' | 'transferAccount'>[],
  accountId: number,
): Promise<{ transferAccounts: Map<string, number>; problems: string[] }> {
  // The list writes the rule's account on every transfer row; only an import uses it.
  const inputsOf = (item: Pick<ImportSelectionItem, 'action' | 'transferAccount'>) =>
    item.action === 'import' && item.transferAccount !== null ? [item.transferAccount] : [];
  let accounts: readonly RegistryRecord['accounts'][] | null = null;
  const { resolved, problems } = await resolveEach(items, inputsOf, async (input): Promise<Resolution<number>> => {
    accounts ??= await readRegistry('accounts');
    const checked = checkTransferAccount(input, accountId, accounts);
    return typeof checked === 'string' ? { error: checked } : { value: checked };
  });
  return { transferAccounts: resolved, problems };
}

function checkTransferAccount(input: string, accountId: number, accounts: readonly RegistryRecord['accounts'][]): number | string {
  const checked = checkReference('accounts', input, accounts, 'write');
  if ('error' in checked) return checked.error;
  const destination = checked.record;
  if (destination.id === accountId) return t('errorTransferSameAccounts', destination.id);
  const origin = accounts.find((account) => account.id === accountId);
  if (origin === undefined) return t('errorAccountNotFoundInList', accountId);
  return transferAccountsProblem(origin, destination) ?? destination.id;
}
