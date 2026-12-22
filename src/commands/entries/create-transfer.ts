import { exitWithError } from '../../utils/action.js';
import { t } from '../../lib/i18n/index.js';
import { fetchCategories, isCreditCard } from '../../lib/api.js';
import { isActiveRecord, resolveReferenceOrThrow } from '../../lib/reference.js';
import type { Account, Category } from '../../types/index.js';

// tipoL of the system "Transferência" category, the one the web app picks
// for a new transfer when the user leaves the category empty.
const TRANSFER_CATEGORY_TIPO_L = 15;

/**
 * Validates --to-account for `entries create -T transfer` and returns the
 * destination account ID. The web app sends a transfer as one entry naming
 * contaOrigem/contaDestino; it refuses the same account on both sides.
 */
export async function resolveTransferDestination(origin: Account, toAccount: string): Promise<number> {
  const destination = await resolveReferenceOrThrow('accounts', toAccount, 'write');
  if (destination.id === origin.id) {
    exitWithError(t('errorTransferSameAccount'));
  }
  checkTransferAccounts(origin, destination);
  return destination.id;
}

/** Transfers the CLI cannot write the way the web app does; shared with update. */
export function checkTransferAccounts(origin: Account, destination: Account): void {
  const problem = transferAccountsProblem(origin, destination);
  if (problem !== null) exitWithError(problem);
}

/** Why the CLI cannot write a transfer between these accounts, or null. */
function transferAccountsProblem(origin: Account, destination: Account): string | null {
  // Paying a card invoice (destination card) and card-to-account transfers
  // carry invoice dates and a plastico the CLI does not model yet.
  if (isCreditCard(origin) || isCreditCard(destination)) return t('errorTransferCreditCard');
  return transferCurrencyProblem(origin, destination);
}

/** Between currencies each half has its own value (valorT), which the CLI has no option for; shared with import. */
export function transferCurrencyProblem(origin: Account, destination: Account): string | null {
  return origin.moeda === destination.moeda ? null : t('errorTransferDifferentCurrencies');
}

/**
 * The category the web app defaults a transfer to, in the entry form and in the import (mdb.js 21282,
 * 46152): the active category of tipoL 15. Null when the catalog has none: there is nothing to default
 * to, so `entries create -T transfer` without --category refuses, and an import row keeps its own category.
 */
export function findTransferCategory(categories: readonly Category[]): Category | null {
  return categories.find((category) => category.tipoL === TRANSFER_CATEGORY_TIPO_L && isActiveRecord(category)) ?? null;
}

/** The category the web app defaults a new transfer to; exits when the catalog has none. */
export async function defaultTransferCategory(): Promise<number> {
  const category = findTransferCategory((await fetchCategories()).items);
  if (category === null) {
    exitWithError(t('errorNoTransferCategory'));
  }
  return category.id;
}
