import type { ptBREntriesSummary as SectionType } from '../pt-BR/summary.js';
import { groupNouns, summaryGroupingMessages } from '../../summary-grouping.js';

const grouping = summaryGroupingMessages(
  groupNouns(
    { column: 'Category', header: 'category' },
    { column: 'Month', header: 'month' },
    { column: 'Account', header: 'account' },
    { column: 'Category', header: 'category and month' },
  ),
  (noun, from, to) => `Summary by ${noun} | ${from} to ${to}`,
);

/** Entries summary, in English. */
export const enEntriesSummary: typeof SectionType = {
  entriesSummaryDescription: () =>
    'Total income and expenses grouped by category (a parent category includes its subcategories), month, or account, or the categories month by month',
  entriesSummaryByOption: () =>
    'Group by: category, month, account, or category-month. With category, a parent category\'s total includes its subcategories, ' +
    'listed below it; --json (own) and --csv (own_*) also give its own value, without the subcategories. ' +
    'category-month is the web\'s Evolução por Categoria: see below',
  entriesSummaryHelp: () =>
    [
      '--by category-month (the web\'s Evolução por Categoria):',
      '  - one row per category and one column per month, then Average and Total; income and expenses in separate blocks;',
      '  - without --from, the 12 months that end at --to or at the current month;',
      '  - Average = Total divided by every month of the period. A month without entries counts as zero, and the current',
      '    and future months count as whole months, with what is already entered, pending and scheduled entries included;',
      '  - without --account, every account counts, inactive ones included, as in the web. The other --by values count only',
      '    the active accounts, so their total can differ from this one;',
      '  - without --regime, the cash view;',
      '  - transfers, card payments and invoice projections never count (--no-invoices changes nothing);',
      '  - it refuses --keywords, --value and --include-transfers, which the web\'s report does not have.',
    ].join('\n'),
  entriesEvolutionNote: (months) =>
    `Average = Total ÷ ${months} month${months === 1 ? '' : 's'} of the period, including months without entries, the current one and future ones. ` +
    'A parent category\'s total includes its subcategories.',
  errorEvolutionFilter: (flag) =>
    `${flag} does not apply to --by category-month: the web's Evolução por Categoria only sums income and expenses and has no such filter.`,
  labelAverage: () => 'Average',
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
