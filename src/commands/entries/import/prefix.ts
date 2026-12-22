import { t } from '../../../lib/i18n/index.js';
import type { BankTransactionRow } from './document.js';

/**
 * Each selected prefix to the one Bank Transaction whose integrationId starts with it, ignoring case.
 * A prefix that matches none, or more than one, is added to `problems`: it fails the whole run.
 */
export function pickBankTransactions(
  bankTransactions: readonly BankTransactionRow[],
  prefixes: readonly string[],
  flag: string,
  problems: string[],
): BankTransactionRow[] {
  const picked: BankTransactionRow[] = [];
  for (const prefix of prefixes) {
    const match = matchPrefix(bankTransactions, prefix, flag);
    if (typeof match === 'string') problems.push(match);
    else if (!picked.includes(match)) picked.push(match);
  }
  return picked;
}

export function unmatchedPrefix(prefix: string, flag: string): string {
  return t('importPrefixNoMatch', flag, prefix);
}

/** The one Bank Transaction whose integrationId starts with `prefix` (ignoring case), or why there is not one. */
export function matchPrefix(
  bankTransactions: readonly BankTransactionRow[],
  prefix: string,
  flag: string,
): BankTransactionRow | string {
  const head = prefix.toLowerCase();
  const matches = bankTransactions.filter((row) => row.integrationId?.toLowerCase().startsWith(head) === true);
  const [match] = matches;
  if (match === undefined) return unmatchedPrefix(prefix, flag);
  if (matches.length > 1) return t('importPrefixManyMatches', flag, prefix, matches.length);
  return match;
}
