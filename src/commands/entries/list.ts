import chalk from 'chalk';
import { logger } from '../../utils/logger.js';
import { t } from '../../lib/i18n/index.js';
import { parseSummaryGrouping } from '../../lib/i18n/summary-grouping.js';
import { exitAfterFlush, exitWithError } from '../../utils/action.js';
import { fetchViewCurrency, normalizeEntries } from '../../lib/api.js';
import { accountCurrencies, loadCurrencySymbol, loadCurrencySymbols } from '../../lib/currencies.js';
import { fetchListEntries, type FailedInvoice } from './card-entries.js';
import { toCsv } from '../../lib/csv.js';
import { rollUpCategories, summarize, totalRow } from '../../lib/summary.js';
import { evolutionSummary } from './category-evolution.js';
import { type FilterOptions, resolveEntryFilters, resolveExcludedCategories } from './filters.js';
import { formatStatus, formatType } from './format.js';
import { formatCurrency, formatMagnitude } from '../../utils/currency.js';
import { loadGoalNamesFor, loadNames, nameOf, tagNames, withGoalName } from './names.js';
import { cell, truncate } from '../../utils/text.js';
import { whenKnown } from '../../lib/unknown-value.js';
import { parseId } from '../../utils/parse.js';
import { newTable } from '../../utils/table.js';
import type { ApiRegime } from '../../types/index.js';
import { regimeCode } from '../../lib/regime.js';
import { parseRegimeOption } from '../regime-option.js';

const LIST_DESCRIPTION_WIDTH = 36;
const LIST_COL_WIDTHS = [12, 12, LIST_DESCRIPTION_WIDTH, 15, 12, 12, 13];
const GOAL_COL_WIDTH = 20;

function reportFailedInvoices(failures: FailedInvoice[]): void {
  for (const failure of failures) {
    console.error(
      chalk.yellow('⚠'),
      t('warningInvoiceReadFailed', failure.cardName, failure.cardId, failure.dueDate, failure.message),
    );
  }
}

async function loadEntries(options: FilterOptions, regime?: ApiRegime) {
  const resolved = await resolveEntryFilters(options);
  const params = { ...resolved.params, regime };
  const { accounts } = resolved;
  const excludedCategories = await resolveExcludedCategories(options.excludeCategory);
  const policy = options.account === undefined ? 'continue' : 'strict';
  const loaded = await fetchListEntries(params, accounts, policy);
  const all = normalizeEntries(loaded.entries);
  const entries = all.filter((e) => e.categoryId === null || !excludedCategories.has(e.categoryId));
  reportFailedInvoices(loaded.failedInvoices);
  if (loaded.failedInvoices.length > 0 && entries.length === 0) {
    await exitAfterFlush(1);
  }
  return { params, accounts, entries, excludedByCategory: all.length - entries.length };
}

function checkOutputFormat(options: { json?: boolean; csv?: boolean }): void {
  if (options.json && options.csv) {
    exitWithError(t('errorJsonOrCsv'));
  }
}

interface ListOptions extends FilterOptions {
  json?: boolean;
  csv?: boolean;
}

export async function listAction(options: ListOptions): Promise<void> {
  checkOutputFormat(options);
  const loaded = await loadEntries(options);
  const { accounts } = loaded;
  const goals = await loadGoalNamesFor(loaded.entries);
  const entries = loaded.entries.map((entry) => withGoalName(entry, goals));

  if (options.json) {
    console.log(JSON.stringify(entries, null, 2));
    return;
  }

  if (options.csv) {
    const names = await loadNames({ tags: entries.some((e) => e.tagIds.length > 0), accounts });
    process.stdout.write(
      toCsv(
        [
          'id', 'date', 'description', 'value', 'type', 'status', 'account', 'category', 'installment',
          'repetition', 'effective_date', 'competence_date', 'transfer_account', 'tags', 'notes', 'document_number', 'savings_goal_id', 'savings_goal_name',
        ],
        entries.map((e) => [
          e.id,
          e.date,
          e.description,
          e.value,
          e.type,
          e.status,
          nameOf(names.accounts, e.accountId),
          e.categoryId === null ? '' : nameOf(names.categories, e.categoryId),
          e.installment,
          e.repetition,
          e.effectiveDate,
          e.competenceDate,
          whenKnown(e.transferAccountId, (id) => (id === null ? '' : nameOf(names.accounts, id))),
          tagNames(names, e.tagIds).join('; '),
          e.notes,
          e.documentNumber,
          e.savingsGoalId,
          e.savingsGoalName,
        ])
      )
    );
    return;
  }

  // The goal column shows only when some entry carries a goal, so a list without goals keeps its width.
  const showGoal = entries.some((e) => e.savingsGoalId != null);
  const head = [t('labelId'), t('labelDate'), t('labelDescription'), t('labelValue'), t('labelType'), t('labelStatus'), t('labelInstallment')];
  const table = newTable({
    head: showGoal ? [...head, t('labelSavingsGoal')] : head,
    style: { head: ['cyan'] },
    colWidths: showGoal ? [...LIST_COL_WIDTHS, GOAL_COL_WIDTH] : LIST_COL_WIDTHS,
  });

  // An entry in its account's currency and the total in the one the list is filtered by, as the web (mdb.js 46635).
  const currencyOf = accountCurrencies(accounts);
  const viewCurrency = await fetchViewCurrency(Promise.resolve(accounts));
  const symbolOf = await loadCurrencySymbols([viewCurrency, ...entries.map((entry) => currencyOf(entry.accountId))]);
  for (const entry of entries) {
    const row = [
      entry.id,
      entry.date,
      truncate(entry.description, LIST_DESCRIPTION_WIDTH),
      formatCurrency(entry.value, symbolOf(currencyOf(entry.accountId))),
      formatType(entry.type),
      cell(entry.status, formatStatus),
      cell(entry.installment),
    ];
    const goal = cell(entry.savingsGoalId, (id) => truncate(String(entry.savingsGoalName ?? id), GOAL_COL_WIDTH));
    table.push(showGoal ? [...row, goal] : row);
  }

  const total = entries.reduce((sum, e) => sum + e.value, 0);
  logger.header(t('entriesListHeader', entries.length, formatCurrency(total, symbolOf(viewCurrency))));
  console.log(table.toString());
}

interface SummaryOptions extends FilterOptions {
  by?: string;
  regime?: string;
  includeTransfers?: boolean;
  json?: boolean;
  csv?: boolean;
}

/** Subcategories indented under their parent, whose own entries get a line of their own, as in the web (`paiPura`, mdb.js 41596). */
function categoryTableRows(rows: ReturnType<typeof rollUpCategories>) {
  const parents = new Set(rows.map((row) => row.parent));
  return rows.flatMap((row) => {
    if (row.parent !== null) return [{ ...row, label: `  ${row.label}` }];
    if (!parents.has(row.key) || row.own.count === 0) return [row];
    return [row, { ...row.own, label: `  ${t('summaryOwnEntries', row.label)}` }];
  });
}

export async function summaryAction(options: SummaryOptions): Promise<void> {
  checkOutputFormat(options);
  const by = parseSummaryGrouping(options.by);
  if (by === undefined) {
    exitWithError(t('errorInvalidBy', options.by ?? ''));
  }
  if (by === 'category-month') return evolutionSummary(options);

  const regime = options.regime === undefined ? undefined : await parseRegimeOption(options.regime);
  const { params, accounts, entries: filtered, excludedByCategory } = await loadEntries(options, regime && regimeCode(regime));
  // Transfers stay optional via --include-transfers. Payments (tipo p) and
  // invoice projections are never income/expense: always leave them out of
  // the summary (real use 2026-10-19).
  const skippedTransfers = options.includeTransfers
    ? 0
    : filtered.filter((e) => e.type === 'transfer').length;
  const skippedPayments = filtered.filter((e) => e.type === 'payment').length;
  const skippedInvoices = filtered.filter((e) => e.type === 'invoice').length;
  const entries = filtered.filter((e) => {
    if (e.type === 'payment' || e.type === 'invoice') return false;
    if (e.type === 'transfer') return Boolean(options.includeTransfers);
    return true;
  });

  const names = by === 'month' ? null : await loadNames({ accounts });
  const rows = summarize(entries, (e) => {
    if (by === 'month') {
      const month = (regime === 'accrual' ? (e.competenceDate ?? e.date) : e.date).slice(0, 7);
      return { key: month, label: month };
    }
    if (by === 'account') {
      return { key: String(e.accountId), label: String(nameOf(names?.accounts, e.accountId)) };
    }
    if (e.categoryId === null) {
      return { key: 'none', label: t('labelNoCategory') };
    }
    return { key: String(e.categoryId), label: String(nameOf(names?.categories, e.categoryId)) };
  });

  // Months read chronologically; other groupings put the biggest spending first.
  rows.sort((a, b) => (by === 'month' ? a.key.localeCompare(b.key) : a.net - b.net));
  const total = totalRow(rows);
  const categoryRows = by === 'category'
    ? rollUpCategories(rows, (row) => {
        // The "no category" row has no ID, so no parent.
        const id = parseId(row.key);
        const parentId = id === undefined ? undefined : names?.categoryParents.get(id);
        return parentId === undefined ? null : { key: String(parentId), label: String(nameOf(names?.categories, parentId)) };
      })
    : null;

  if (options.json) {
    console.log(
      JSON.stringify(
        { groupBy: by, regime: regime ?? null, from: params.startDate, to: params.endDate, skippedTransfers, skippedPayments, skippedInvoices, excludedByCategory, rows: categoryRows ?? rows, total },
        null,
        2
      )
    );
    return;
  }

  if (options.csv && categoryRows) {
    const labels = new Map(categoryRows.map((r) => [r.key, r.label]));
    process.stdout.write(
      toCsv(
        [by, 'entries', 'income', 'expenses', 'net', 'own_entries', 'own_income', 'own_expenses', 'own_net', 'parent'],
        [...categoryRows, { ...total, own: total, parent: null }].map((r) => [
          r.label, r.count, r.income, r.expenses, r.net,
          r.own.count, r.own.income, r.own.expenses, r.own.net,
          r.parent === null ? '' : labels.get(r.parent),
        ])
      )
    );
    return;
  }

  if (options.csv) {
    process.stdout.write(
      toCsv(
        [by, 'entries', 'income', 'expenses', 'net'],
        [...rows, total].map((r) => [r.label, r.count, r.income, r.expenses, r.net])
      )
    );
    return;
  }

  // Every figure in the currency the sums are filtered by, as the web's reports (mdb.js 44371-44430).
  const symbol = await loadCurrencySymbol(await fetchViewCurrency(Promise.resolve(accounts)));
  const table = newTable({
    head: [
      t('summaryGroupColumn', by),
      t('labelEntries'),
      t('labelIncome'),
      t('labelExpenses'),
      t('labelNet'),
    ],
    style: { head: ['cyan'] },
  });
  for (const row of categoryRows ? categoryTableRows(categoryRows) : rows) {
    table.push([row.label, row.count, formatMagnitude(row.income, symbol), formatMagnitude(row.expenses, symbol), formatCurrency(row.net, symbol)]);
  }
  table.push([
    chalk.bold(total.label),
    chalk.bold(String(total.count)),
    formatMagnitude(total.income, symbol),
    formatMagnitude(total.expenses, symbol),
    formatCurrency(total.net, symbol),
  ]);

  const header = t('entriesSummaryHeader', by, params.startDate, params.endDate);
  logger.header(regime ? `${header} | ${t(regime === 'cash' ? 'summaryRegimeCash' : 'summaryRegimeAccrual')}` : header);
  console.log(table.toString());
  if (categoryRows?.some((row) => row.parent !== null)) {
    console.log(chalk.gray(`\n${t('entriesSummarySubcategories')}`));
  }
  if (excludedByCategory > 0) {
    console.log(chalk.gray(`\n${t('entriesExcludedByCategory', excludedByCategory)}`));
  }
  if (skippedTransfers > 0) {
    console.log(chalk.gray(`\n${t('entriesSkippedTransfers', skippedTransfers)}`));
  }
  if (skippedPayments > 0) {
    console.log(chalk.gray(`\n${t('entriesSkippedPayments', skippedPayments)}`));
  }
  if (skippedInvoices > 0) {
    console.log(chalk.gray(`\n${t('entriesSkippedInvoices', skippedInvoices)}`));
  }
}
