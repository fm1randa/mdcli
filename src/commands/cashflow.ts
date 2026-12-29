import chalk from 'chalk';
import { Command } from 'commander';
import { fetchViewCurrency } from '../lib/api.js';
import { defaultGrouping, loadCashFlow, parseCashFlowGrouping, type CashFlowGrouping, type CashFlowReport } from '../lib/cash-flow.js';
import { loadCurrencySymbol } from '../lib/currencies.js';
import { monthRange, today } from '../lib/dates.js';
import { t } from '../lib/i18n/index.js';
import { action } from '../utils/action.js';
import { formatCurrency } from '../utils/currency.js';
import { logger } from '../utils/logger.js';
import { newTable } from '../utils/table.js';
import { parsePeriodOptions, type PeriodOptions } from './period-options.js';

interface CashFlowOptions extends PeriodOptions {
  by?: string;
  pending?: boolean;
  json?: boolean;
}

/** `symbol`, the currency the report is read in (moedaService.moeda, mdb.js 44487). */
function printCashFlow(report: CashFlowReport, symbol: string): void {
  const money = (value: number) => formatCurrency(value, symbol);
  const { period, total } = report;
  const table = newTable({
    head: [t('cashflowPeriod'), t('cashflowIncome'), t('cashflowExpenses'), t('cashflowNet'), t('cashflowBalance')],
    style: { head: ['cyan'] },
  });
  table.push([t('cashflowOpening'), '', '', '', money(report.openingBalance)]);
  for (const row of report.rows) {
    table.push([row.key, money(row.income), money(row.expenses), money(row.net), money(row.balance)]);
  }
  table.push([chalk.bold(t('labelTotal')), money(total.income), money(total.expenses), money(total.net), money(report.closingBalance)]);
  logger.header(t('cashflowHeader', period.start, period.end));
  console.log(table.toString());
}

function parseBy(input: string): CashFlowGrouping {
  const by = parseCashFlowGrouping(input);
  if (by === undefined) throw new Error(t('errorInvalidCashflowBy', input));
  return by;
}

async function cashflowAction(options: CashFlowOptions): Promise<void> {
  const period = parsePeriodOptions(options, monthRange(today().slice(0, 7)));
  const by = options.by === undefined ? defaultGrouping(period) : parseBy(options.by);
  const report = await loadCashFlow({ period, by, pending: options.pending === true });
  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  printCashFlow(report, await loadCurrencySymbol(await fetchViewCurrency()));
}

export const cashflowCommand = new Command('cashflow')
  .description(t('cashflowDescription'))
  .option('-m, --month <YYYY-MM>', t('budgetMonthOption'))
  .option('-f, --from <date>', t('budgetFromOption'))
  .option('-t, --to <date>', t('budgetToOption'))
  .option('-b, --by <grouping>', t('cashflowByOption'))
  .option('--pending', t('cashflowPendingOption'))
  .option('--json', t('jsonOption'))
  .addHelpText('after', () => `\n${t('cashflowHelp')}`)
  .action(action(cashflowAction));
