import { fetchAccountById } from '../../../lib/api.js';
import { resolveId } from '../../../lib/aliases.js';
import { t } from '../../../lib/i18n/index.js';
import { TRANSFER_CATEGORY_TIPO_L, transferAccountsProblem } from '../create-transfer.js';
import type { CategoryCatalog } from '../category.js';
import type { ImportDocument, ImportSelectionItem } from './document.js';

/**
 * A row the rule makes a transfer (it names `contaT`) takes a transfer category: the web replaces a
 * suggestion of another tipo, or none, by the default transfer category, tipoL 15 (mdb.js 20842-20844, 21282).
 */
export async function fillTransferCategories(document: ImportDocument, catalog: CategoryCatalog): Promise<void> {
  const rows = document.transactions.filter((row) => row.transferAccount !== null);
  if (rows.length === 0) return;
  const categories = await catalog();
  const fallback = categories.find((category) => category.tipoL === TRANSFER_CATEGORY_TIPO_L && category.status);
  if (fallback === undefined) return;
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
  items: readonly ImportSelectionItem[],
  accountId: number,
): Promise<{ transferAccounts: Map<string, number>; problems: string[] }> {
  const transferAccounts = new Map<string, number>();
  const refused = new Map<string, string>();
  const problems: string[] = [];
  for (const item of items) {
    // The list writes the rule's account on every transfer row; only an import uses it.
    const input = item.action === 'import' ? item.transferAccount : null;
    if (input === null) continue;
    if (!transferAccounts.has(input) && !refused.has(input)) {
      const checked = await checkTransferAccount(input, accountId);
      if (typeof checked === 'string') refused.set(input, checked);
      else transferAccounts.set(input, checked);
    }
    const error = refused.get(input);
    if (error !== undefined) problems.push(`${item.id}: ${error}`);
  }
  return { transferAccounts, problems };
}

async function checkTransferAccount(input: string, accountId: number): Promise<number | string> {
  const id = await resolveId('accounts', input);
  const destination = id === null ? undefined : await fetchAccountById(id);
  if (id === null || destination === undefined) return t('errorUnknownAccount', input);
  if (id === accountId) return t('errorTransferSameAccounts', id);
  const origin = await fetchAccountById(accountId);
  if (origin === undefined) return t('errorAccountNotFoundInList', accountId);
  return transferAccountsProblem(origin, destination) ?? id;
}
