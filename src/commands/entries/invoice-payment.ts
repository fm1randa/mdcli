import { t } from '../../lib/i18n/index.js';
import type { ReadCategory } from '../../lib/api/registry-contract.js';

/** What `entries update` asks to change that an invoice payment may refuse. */
interface InvoicePaymentEdit {
  requestedType: 'd' | 'r' | 't' | undefined;
  category: ReadCategory | null;
  /** --account or --to-account was given. */
  changesAccounts: boolean;
}

/**
 * The one owner of what an invoice payment (tipo p) refuses. The web edits it
 * as a transfer (mdb.js, tipo == "t" || tipo == "p"): its type is locked, its
 * category is a transfer one, and one side of it is always the card being paid.
 */
export function checkInvoicePaymentEdit(entryId: number, { requestedType, category, changesAccounts }: InvoicePaymentEdit): void {
  if (changesAccounts) throw new Error(t('errorInvoicePaymentAccounts', entryId));
  if (requestedType !== undefined) throw new Error(t('errorInvoicePaymentTypeChange'));
  if (category !== null && category.tipo !== 't') throw new Error(t('errorInvoicePaymentCategory', entryId));
}
