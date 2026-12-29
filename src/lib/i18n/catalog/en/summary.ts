import type { ptBREntriesSummary as SectionType } from '../pt-BR/summary.js';
import { groupNouns, summaryGroupingMessages } from '../../summary-grouping.js';

const grouping = summaryGroupingMessages(
  groupNouns(
    { column: 'Category', header: 'category' },
    { column: 'Month', header: 'month' },
    { column: 'Account', header: 'account' },
  ),
  (noun, from, to) => `Summary by ${noun} | ${from} to ${to}`,
);

/** Entries summary, in English. */
export const enEntriesSummary: typeof SectionType = {
  entriesSummaryDescription: () =>
    'Total income and expenses grouped by category (a parent category includes its subcategories), month, or account',
  entriesSummaryByOption: () => 
    'Group by: category, month, or account. With category, a parent category\'s total includes its subcategories, ' +
    'listed below it; --json (own) and --csv (own_*) also give its own value, without the subcategories',
  entriesSummaryIncludeTransfersOption: () =>
    'Count transfers between accounts (left out by default)',
  entriesSummaryRegimeOption: () =>
    'Totals view: cash or accrual, like the web reports',
  summaryRegimeCash: () => 'cash view',
  summaryRegimeAccrual: () => 'accrual view',
  summaryOwnEntries: (category) => `${category} (own value)`,
  entriesSummarySubcategories: () =>
    'A parent category\'s total includes its subcategories; the grand total counts each entry once.',
  summaryGroupColumn: grouping.summaryGroupColumn,
  entriesSummaryHeader: grouping.entriesSummaryHeader,
  entriesExcludedByCategory: (count) =>
    `${count} entr${count === 1 ? 'y' : 'ies'} left out by --exclude-category.`,
  entriesSkippedTransfers: (count) =>
    `${count} transfer(s) left out. Use --include-transfers to count them.`,
  entriesSkippedPayments: (count) =>
    `${count} card payment(s) left out of the summary.`,
  entriesSkippedInvoices: (count) =>
    `${count} invoice projection(s) left out of the summary.`,
};
