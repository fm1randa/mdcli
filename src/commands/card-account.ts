import { exitWithError } from '../utils/action.js';
import { t } from '../lib/i18n/index.js';
import { isCreditCard } from '../lib/api.js';
import { resolveReferenceOrThrow } from '../lib/reference.js';
import type { Account } from '../types/index.js';

/** The credit card an -a value names, or exit with why it is not one. */
export async function resolveCardOrExit(input: string): Promise<Account> {
  const account = await resolveReferenceOrThrow('accounts', input, 'read');
  if (!isCreditCard(account)) {
    exitWithError(t('errorNotCreditCard', account.id));
  }
  return account;
}
