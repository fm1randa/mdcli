import { exitWithError } from '../../utils/action.js';
import { t } from '../../lib/i18n/index.js';
import { fetchCategories, isCreditCard } from '../../lib/api.js';
import { isActiveRecord, resolveReferenceOrThrow } from '../../lib/reference.js';
import type { CreateEntryAgenda, CreateEntryPayload } from '../../types/index.js';
import type { ReadAccount, ReadCategory } from '../../lib/api/registry-contract.js';
import { knownOrFail } from '../../lib/unknown-value.js';
import { formCardDueDate } from './card-invoice.js';

// tipoL of the system "Transferência" category, the one the web app picks
// for a new transfer when the user leaves the category empty.
const TRANSFER_CATEGORY_TIPO_L = 15;
// tipoL of the system category of an invoice payment, the one the web app picks
// when the destination is a card (mdb.js 45940-45955).
const CARD_PAYMENT_CATEGORY_TIPO_L = 18;

/**
 * Validates --to-account for `entries create -T transfer` and returns the
 * destination account. The web app sends a transfer as one entry naming
 * contaOrigem/contaDestino; it refuses the same account on both sides.
 */
export async function resolveTransferDestination(origin: ReadAccount, toAccount: string): Promise<ReadAccount> {
  const destination = await resolveReferenceOrThrow('accounts', toAccount, 'write');
  if (destination.id === origin.id) {
    exitWithError(t('errorTransferSameAccount'));
  }
  checkTransferAccounts('create', origin, destination);
  return destination;
}

/** Transfers the CLI cannot write the way the web app does; shared with update. */
export function checkTransferAccounts(op: 'create' | 'update', origin: ReadAccount, destination: ReadAccount): void {
  const problem = cardTransferProblem({ op, origin, destination }) ?? transferCurrencyProblem(origin, destination);
  if (problem !== null) exitWithError(problem);
}

type CardTransfer =
  | { op: 'create' | 'update'; origin: ReadAccount; destination: ReadAccount }
  /** `value` is signed from the statement's side; `other` is the account the row names. */
  | { op: 'import'; statementIsCard: boolean; other: ReadAccount; value: number };

/**
 * The one owner of which transfers with a credit card the CLI writes: a new one from an account to a
 * card, which pays its invoice. The rest is refused:
 * - out of a card, the web also sends the card's invoice date and a plastico, not modeled here;
 * - on a card's own statement, the import also sends the invoice due date (`ht`, mdb.js 22009-22033);
 * - on update, the web form keeps the destination's old planned date (`et()`, mdb.js 46105-46117), and
 *   nothing shows which invoice the server then puts the payment on.
 */
export function cardTransferProblem(transfer: CardTransfer): string | null {
  switch (transfer.op) {
    case 'create':
      return isCreditCard(transfer.origin) ? t('errorTransferFromCard') : null;
    case 'update':
      return isCreditCard(transfer.origin) || isCreditCard(transfer.destination) ? t('errorTransferMoveCard') : null;
    case 'import':
      return transfer.statementIsCard || (isCreditCard(transfer.other) && transfer.value > 0) ? t('errorImportTransferCard') : null;
  }
}

/** Between currencies each half has its own value (valorT), which the CLI has no option for; shared with import. */
export function transferCurrencyProblem(origin: ReadAccount, destination: ReadAccount): string | null {
  return origin.moeda === destination.moeda ? null : t('errorTransferDifferentCurrencies');
}

/**
 * The category the web app defaults a transfer to, in the entry form and in the import (mdb.js 21282,
 * 46152): the active category of tipoL 15. Undefined when the catalog has none: there is nothing to default
 * to, so `entries create -T transfer` without --category refuses, and an import row keeps its own category.
 */
export function findTransferCategory(categories: readonly ReadCategory[]): ReadCategory | undefined {
  return categories.find((category) => knownOrFail(category.tipoL) === TRANSFER_CATEGORY_TIPO_L && isActiveRecord(category));
}

/** The category the web app defaults a new transfer to that destination to; exits when the catalog has none. */
export async function defaultTransferCategory(destination: ReadAccount): Promise<number> {
  const { items } = await fetchCategories();
  const category = isCreditCard(destination)
    ? items.find((item) => knownOrFail(item.tipoL) === CARD_PAYMENT_CATEGORY_TIPO_L && isActiveRecord(item))
    : findTransferCategory(items);
  if (!category) {
    exitWithError(t('errorNoTransferCategory'));
  }
  return category.id;
}

/**
 * Refuses a category the web's picker does not offer when the destination is a card: one that is not
 * for transfers, or whose `contaDestino` condition leaves cards out (mdb.js 12144-12176).
 */
export function checkCardPaymentCategory(category: ReadCategory): void {
  const accepted = knownOrFail(category.permissoes).lancamento?.contaDestino?.tipo;
  const offered = accepted === undefined || accepted.v.includes('CARTAOCREDITO') === (accepted.c === 'in');
  if (category.tipo !== 't' || !offered) {
    throw new Error(t('errorCardPaymentCategory', category.nome, category.id));
  }
}

interface NewTransfer {
  origin: ReadAccount;
  destination: ReadAccount;
  /** The value of the whole transfer; the destination half of a same-currency transfer mirrors it. */
  total: number;
  /** Confirmado is on: the transfer has an effective value. */
  effective: boolean;
  date: string;
  agenda: CreateEntryAgenda | undefined;
}

/**
 * The fields only a new transfer carries: both accounts and no `conta`, as the web app sends it. To a
 * card, which pays its invoice, the form adds the last two (`tt` and `ut`, mdb.js 46109-46118, 46380-46385).
 */
export async function transferFields({ origin, destination, total, effective, date, agenda }: NewTransfer): Promise<
  Pick<CreateEntryPayload, 'contaOrigem' | 'contaDestino' | 'transferencia' | 'valorT' | 'valorPrevistoT' | 'valorEfetivoT' | 'dataCompetencia' | 'dataPrevistaDestino'>
> {
  const mirrored = Math.abs(total);
  return {
    contaOrigem: origin.id,
    contaDestino: destination.id,
    transferencia: true,
    valorT: mirrored,
    valorPrevistoT: mirrored,
    valorEfetivoT: effective ? mirrored : null,
    ...(isCreditCard(destination) && {
      dataCompetencia: date,
      dataPrevistaDestino: await formCardDueDate(destination, date, agenda),
    }),
  };
}
