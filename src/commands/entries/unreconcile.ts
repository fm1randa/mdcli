import { fetchAccounts, isCreditCard } from '../../lib/api.js';
import { t } from '../../lib/i18n/index.js';
import type { Entry } from '../../types/index.js';
import { isTransferLike } from './type.js';
import { transferSides } from './update-transfer.js';

/**
 * Checks that --unreconcile applies to the entry, and tells whether it is a
 * card purchase, where the web saves Conciliado off differently (status.ts).
 * An entry that is not reconciled is refused: the web's toggle would
 * reconcile it, and saving it as confirmed would confirm a pending one.
 */
export async function checkUnreconcile(entryId: number, existing: Entry): Promise<{ isCard: boolean }> {
  if (existing.conciliado !== true && existing.status !== 'conciliado') {
    throw new Error(t('errorNotReconciled', entryId));
  }
  const isTransfer = isTransferLike(existing.tipo);
  // The web form reads a transfer from its origin side.
  const accountId = isTransfer ? transferSides(entryId, existing).origin : existing.conta;
  const { items } = await fetchAccounts();
  const account = items.find((item) => item.id === accountId);
  if (!account) throw new Error(t('errorAccountNotFoundInList', accountId));
  const isCard = isCreditCard(account);
  if (isCard && isTransfer) throw new Error(t('errorUnreconcileCardTransfer', entryId));
  return { isCard };
}
