import type { ReadAccount, ReadCurrency } from './api/registry-contract.js';
import { UnknownValue } from './unknown-value.js';
import { BRL_SYMBOL, UNLISTED_SYMBOL } from '../utils/currency.js';
import { fetchAccounts, fetchCurrencies } from './api/registry.js';

/** BRL, the currency the web falls back to when the user has none (`utilizacao.moeda || 1`, mdb.js 19065). */
export const DEFAULT_CURRENCY = 1;

/** The symbol the web's `moeda` filter shows for a currency ID; `UNLISTED_SYMBOL` for one the list lacks. */
export type SymbolOf = (currency: number) => string;

// Read once per run, as moedaService loads the list once.
let currencies: Promise<ReadCurrency[]> | null = null;

/**
 * The symbols of the currencies `used`: BRL alone keeps its R$ without a request, any other
 * currency reads the list the web reads (GET /cadastros/contas/moedas, mdb.js 17302).
 */
export async function loadCurrencySymbols(used: Iterable<number>): Promise<SymbolOf> {
  if ([...used].every((id) => id === DEFAULT_CURRENCY)) return (id) => (id === DEFAULT_CURRENCY ? BRL_SYMBOL : UNLISTED_SYMBOL);
  const symbols = new Map((await (currencies ??= fetchCurrencies())).map(({ id, simbolo }) => [id, simbolo instanceof UnknownValue ? UNLISTED_SYMBOL : simbolo]));
  return (id) => symbols.get(id) ?? UNLISTED_SYMBOL;
}

/** The symbol of one currency, for figures that all belong to one account. */
export async function loadCurrencySymbol(currency: number): Promise<string> {
  return (await loadCurrencySymbols([currency]))(currency);
}

/** Each account's currency by ID, as the web's moedaConta filter reads it: an account it does not know is BRL (mdb.js 19072-19077). */
export function accountCurrencies(accounts: readonly ReadAccount[]): (accountId: number) => number {
  const byId = new Map(accounts.map((account) => [account.id, account.moeda]));
  return (accountId) => byId.get(accountId) ?? DEFAULT_CURRENCY;
}

/** The symbol of an account's currency; `accounts`, the registry when the caller already read it. */
export async function loadAccountSymbol(accountId: number, accounts?: readonly ReadAccount[]): Promise<string> {
  return loadCurrencySymbol(accountCurrencies(accounts ?? (await fetchAccounts()).items)(accountId));
}
