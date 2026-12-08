import chalk from 'chalk';
import { logger } from '../../utils/logger.js';
import { exitWithError } from '../../utils/action.js';
import { t } from '../../lib/i18n/index.js';
import { fetchAccountBalances, fetchAccounts, isActiveAccount, normalizeAccounts } from '../../lib/api.js';
import { calendarDay, getCurrentMonthRange, isCalendarDate } from '../../lib/dates.js';
import type { AccountWithBalance } from '../../types/index.js';
import { formatStatus } from './format.js';
import { formatCurrency } from '../../utils/currency.js';
import { loadCurrencySymbols } from '../../lib/currencies.js';
import { cell } from '../../utils/text.js';
import { newTable } from '../../utils/table.js';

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

  const accounts: AccountWithBalance[] = normalizeAccounts({ ...response, items }).map((acc, i) => {
    const raw = items[i];
    const sum = byAccount.get(acc.id);
    return {
      ...acc,
      balance: sum?.confirmado ?? null,
      projectedBalance: sum?.projetado ?? null,
      balanceDate,
      bankBalance: raw.saldoUltimoExtrato ?? null,
      bankBalanceDate: calendarDay(raw.dataUltimoExtrato),
    };
  });

  if (options.json) {
    console.log(JSON.stringify(accounts, null, 2));
    return;
  }

  // Each figure in its account's currency, as the web's moedaConta filter (mdb.js 19072-19077).
  const symbolOf = await loadCurrencySymbols(items.map((a) => a.moeda));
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

  for (const [i, acc] of accounts.entries()) {
    const symbol = symbolOf(items[i].moeda);
    const money = (value: number) => formatCurrency(value, symbol);
    table.push([
      acc.id.toString(),
      acc.name,
      acc.type,
      cell(acc.bank),
      cell(acc.balance, money),
      cell(acc.projectedBalance, money),
      cell(acc.bankBalance, (balance) => `${money(balance)}${acc.bankBalanceDate ? chalk.gray(` (${acc.bankBalanceDate})`) : ''}`),
      formatStatus(acc.active, acc.closed),
    ]);
  }

  logger.header(t('accountsHeader', accounts.length, balanceDate));
  console.log(table.toString());
}
