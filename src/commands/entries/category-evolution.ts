import chalk from 'chalk';
import { fetchViewCurrency } from '../../lib/api.js';
import { loadCategoryEvolution, NO_CATEGORY_KEY, type CategoryEvolution, type EvolutionBlock, type EvolutionRow } from '../../lib/category-evolution.js';
import { toCsv } from '../../lib/csv.js';
import { loadCurrencySymbol } from '../../lib/currencies.js';
import { isCalendarDate, monthRange, shiftDueDate, today } from '../../lib/dates.js';
import { t } from '../../lib/i18n/index.js';
import { regimeCode, type Regime } from '../../lib/regime.js';
import { formatCurrency } from '../../utils/currency.js';
import { logger } from '../../utils/logger.js';
import { newTable } from '../../utils/table.js';
import { parsePeriodOptions } from '../period-options.js';
import { parseRegimeOption } from '../regime-option.js';
import { type FilterOptions, resolveEntryFilters, resolveExcludedCategories } from './filters.js';
import { loadNames, nameOf } from './names.js';

export interface EvolutionOptions extends FilterOptions {
  regime?: string;
  includeTransfers?: boolean;
  json?: boolean;
  csv?: boolean;
}

/** Months the report covers when the user gives no start, the current one included. */
const DEFAULT_MONTHS = 12;
/** TIPO_DESPESA | TIPO_RECEITA (mdb.js 43973): the report has no transfers. */
const INCOME_AND_EXPENSES = 3;

type Figures = EvolutionBlock['total'];

function evolutionPeriod({ from, to }: EvolutionOptions) {
  const current = monthRange(today().slice(0, 7));
  const last = to !== undefined && isCalendarDate(to) ? to : current.end;
  const start = shiftDueDate(`${last.slice(0, 7)}-01`, 1 - DEFAULT_MONTHS);
  return parsePeriodOptions({ from: from ?? start, to: to ?? current.end }, current);
}

/** The filters the web's report does not have: applying them to its sums could give a total that ignores them. */
function refuseOtherFilters(options: EvolutionOptions): void {
  const given = [
    ['--keywords', options.keywords !== undefined],
    ['--value', options.value !== undefined],
    ['--include-transfers', options.includeTransfers === true],
  ] as const;
  for (const [flag, isGiven] of given) {
    if (isGiven) throw new Error(t('errorEvolutionFilter', flag));
  }
}

function printCsv({ months, income, expenses }: CategoryEvolution): void {
  const values = (figures: Figures) => [...Object.values(figures.months), figures.average, figures.total];
  const rowsOf = (type: string, { rows, total }: EvolutionBlock) => {
    const labels = new Map(rows.map((row) => [row.key, row.label]));
    return [
      ...rows.map((row) => [
        type, row.key === NO_CATEGORY_KEY ? '' : row.key, row.label, row.parent, row.parent === null ? '' : labels.get(row.parent),
        ...values(row), ...values(row.own),
      ]),
      [type, '', t('labelTotal'), '', '', ...values(total), ...values(total)],
    ];
  };
  const columns = [...months, 'average', 'total'];
  process.stdout.write(
    toCsv(
      ['type', 'category_id', 'category', 'parent_id', 'parent', ...columns, ...columns.map((column) => `own_${column}`)],
      [...rowsOf('income', income), ...rowsOf('expense', expenses)]
    )
  );
}

/** Subcategories indented under their parent, whose own entries get a line of their own, as in the summary by category. */
function tableRows(rows: readonly EvolutionRow[]): (Figures & { label: string })[] {
  const parents = new Set(rows.map((row) => row.parent));
  return rows.flatMap((row) => {
    if (row.parent !== null) return [{ ...row, label: `  ${row.label}` }];
    if (!parents.has(row.key) || Object.values(row.own.months).every((value) => value === 0)) return [row];
    return [row, { ...row.own, label: `  ${t('summaryOwnEntries', row.label)}` }];
  });
}

function printBlock(title: string, { rows, total }: EvolutionBlock, months: readonly string[], symbol: string): void {
  const table = newTable({
    head: [title, ...months, t('labelAverage'), t('labelTotal')],
    style: { head: ['cyan'] },
  });
  for (const row of [...tableRows(rows), { ...total, label: chalk.bold(t('labelTotal')) }]) {
    table.push([row.label, ...[...Object.values(row.months), row.average, row.total].map((value) => formatCurrency(value, symbol))]);
  }
  console.log(table.toString());
}

/** `entries summary --by category-month`, the web's Evolução por Categoria. */
export async function evolutionSummary(options: EvolutionOptions): Promise<void> {
  refuseOtherFilters(options);
  const { start, end } = evolutionPeriod(options);
  // The web always sends a regime, cash until the user switches it (mdb.js 42121).
  const regime: Regime = options.regime === undefined ? 'cash' : await parseRegimeOption(options.regime);
  const { params, accounts } = await resolveEntryFilters({ ...options, from: start, to: end });
  const entryType = (params.entryType ?? INCOME_AND_EXPENSES) & INCOME_AND_EXPENSES;
  if (entryType === 0) throw new Error(t('errorEvolutionFilter', `--type ${options.type ?? ''}`));
  const excluded = await resolveExcludedCategories(options.excludeCategory);
  const names = await loadNames({ accounts });
  const evolution = await loadCategoryEvolution(
    { ...params, accountIds: options.account === undefined ? undefined : params.accountIds, entryType, regime: regimeCode(regime) },
    excluded,
    (id) => String(nameOf(names.categories, id)),
  );

  if (options.json) {
    console.log(JSON.stringify({ groupBy: 'category-month', regime, from: start, to: end, ...evolution }, null, 2));
    return;
  }
  if (options.csv) {
    printCsv(evolution);
    return;
  }

  const symbol = await loadCurrencySymbol(await fetchViewCurrency(Promise.resolve(accounts)));
  logger.header(`${t('entriesSummaryHeader', 'category-month', start, end)} | ${t(regime === 'cash' ? 'summaryRegimeCash' : 'summaryRegimeAccrual')}`);
  printBlock(t('labelIncome'), evolution.income, evolution.months, symbol);
  printBlock(t('labelExpenses'), evolution.expenses, evolution.months, symbol);
  console.log(chalk.gray(`\n${t('entriesEvolutionNote', evolution.months.length)}`));
}
