import { checkReference, lazyRegistry, type RegistryRecord } from '../../../lib/reference.js';
import { t } from '../../../lib/i18n/index.js';
import type { ReadAccount } from '../../../lib/api/registry-contract.js';
import { findTransferCategory, transferCurrencyProblem } from '../create-transfer.js';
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
 * imported Account itself, or another currency.
 */
export async function selectionTransferAccounts(
  items: readonly Pick<ImportSelectionItem, 'id' | 'action' | 'transferAccount'>[],
  accountId: number,
): Promise<{ transferAccounts: Map<string, ReadAccount>; problems: string[] }> {
  // The list writes the rule's account on every transfer row; only an import uses it.
  const inputsOf = (item: Pick<ImportSelectionItem, 'action' | 'transferAccount'>) =>
    item.action === 'import' && item.transferAccount !== null ? [item.transferAccount] : [];
  const accounts = lazyRegistry('accounts');
  const { resolved, problems } = await resolveEach(items, inputsOf, async (input): Promise<Resolution<ReadAccount>> =>
    checkTransferAccount(input, accountId, await accounts()));
  return { transferAccounts: resolved, problems };
}

function checkTransferAccount(input: string, accountId: number, accounts: readonly RegistryRecord['accounts'][]): Resolution<ReadAccount> {
  const checked = checkReference('accounts', input, accounts, 'write');
  if ('error' in checked) return checked;
  const destination = checked.record;
  if (destination.id === accountId) return { error: t('errorTransferSameAccounts', destination.id) };
  const origin = accounts.find((account) => account.id === accountId);
  if (origin === undefined) return { error: t('errorAccountNotFoundInList', accountId) };
  const problem = transferCurrencyProblem(origin, destination);
  return problem === null ? { value: destination } : { error: problem };
}

/**
 * The web's transfer (`v()`, mdb.js 21039-21086): tipo `t` is sent as `transferencia: true`, and
 * `contaT` names the other Account. A positive value comes in from it (`conta` is the destination)
 * and carries `valorT`; a negative one goes out to it, without `valorT`, as the web leaves it unset.
 */
export function asTransfer(entry: Record<string, unknown>, value: number, transferAccountId: number): void {
  delete entry.tipo;
  entry.transferencia = true;
  entry.contaT = transferAccountId;
  if (value > 0) {
    entry.contaDestino = entry.conta;
    entry.contaOrigem = transferAccountId;
    entry.valorT = value;
    entry.valorPrevistoT = value;
    if (entry.confirmado === true) entry.valorEfetivoT = value;
  } else {
    entry.contaDestino = transferAccountId;
    entry.contaOrigem = entry.conta;
  }
}
