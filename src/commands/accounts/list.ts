import chalk from 'chalk';
import { logger } from '../../utils/logger.js';
import { exitWithError } from '../../utils/action.js';
import { t } from '../../lib/i18n/index.js';
import { fetchAccountBalances, fetchAccounts, isActiveAccount, normalizeAccount } from '../../lib/api.js';
import { calendarDay, getCurrentMonthRange, isCalendarDate } from '../../lib/dates.js';
import type { AccountWithBalance } from '../../types/index.js';
import type { ListedAccount } from '../../lib/normalize.js';
import { whenKnown, type Decoded } from '../../lib/unknown-value.js';
import { formatStatus } from './format.js';
import { formatCurrency } from '../../utils/currency.js';
import { loadCurrencySymbols } from '../../lib/currencies.js';
import { cell } from '../../utils/text.js';
import { newTable } from '../../utils/table.js';

/** A row of `accounts list`: what comes from the bank may be unknown. */
type AccountRow = ListedAccount & Pick<AccountWithBalance, 'balance' | 'projectedBalance' | 'balanceDate'> & Decoded<Pick<AccountWithBalance, 'bankBalance' | 'bankBalanceDate'>>;

export async function listAction(options: { json?: boolean; active?: boolean; at?: string }): Promise<void> {
  if (options.at !== undefined && !isCalendarDate(options.at)) {
    exitWithError(t('errorInvalidAtDate', options.at));
  }
  // The web's panels default to the last day of the current month.
  const balanceDate = options.at ?? getCurrentMonthRange().endDate;

  const response = await fetchAccounts();
  const sums = await fetchAccountBalances(response.items, balanceDate);
  const byAccount = new Map(sums.map((s) => [s.conta, s]));
  const items = options.active ? response.items.filter(isActiveAccount) : response.items;

  const rows = items.map((raw): { account: AccountRow; currency: number } => {
    const sum = byAccount.get(raw.id);
    return {
      account: {
        ...normalizeAccount(raw),
        balance: sum?.confirmado ?? null,
        projectedBalance: sum?.projetado ?? null,
        balanceDate,
        bankBalance: raw.saldoUltimoExtrato ?? null,
        bankBalanceDate: whenKnown(raw.dataUltimoExtrato, calendarDay),
      },
      currency: raw.moeda,
    };
  });

  if (options.json) {
    console.log(JSON.stringify(rows.map((row) => row.account), null, 2));
    return;
  }

  // Each figure in its account's currency, as the web's moedaConta filter (mdb.js 19072-19077).
  const symbolOf = await loadCurrencySymbols(rows.map((row) => row.currency));
  const table = newTable({
    head: [
      t('labelId'),
      t('labelName'),
      t('labelType'),
      t('labelBank'),
      t('accountTableConfirmed'),
      t('accountTableProjected'),
      t('accountTableBankStatement'),
      t('labelStatus'),
    ],
    style: { head: ['cyan'] },
  });

  for (const { account: acc, currency } of rows) {
    const symbol = symbolOf(currency);
    const money = (value: number) => formatCurrency(value, symbol);
    table.push([
      acc.id.toString(),
      acc.name,
      acc.type,
      cell(acc.bank),
      cell(acc.balance, money),
      cell(acc.projectedBalance, money),
      cell(acc.bankBalance, (balance) => `${money(balance)}${acc.bankBalanceDate ? chalk.gray(` (${String(acc.bankBalanceDate)})`) : ''}`),
      formatStatus(acc.active, acc.closed),
    ]);
  }

  logger.header(t('accountsHeader', rows.length, balanceDate));
  console.log(table.toString());
}
