import chalk from 'chalk';
import { t } from '../../../lib/i18n/index.js';
import { formatCurrency } from '../../../utils/currency.js';
import { logger } from '../../../utils/logger.js';
import { newTable } from '../../../utils/table.js';
import { cell, listCell } from '../../../utils/text.js';
import type { ImportDocument, BankTransactionRow, SuggestedCategory } from './document.js';
import { earliestSince } from './since.js';

/** Why there is nothing to list or import, and how to load more. */
export function nothingNewMessage(document: ImportDocument): string {
  const none = t('importNothingNew', document.since ?? '-');
  const floor = earliestSince();
  if (document.since !== null && document.since <= floor) return none;
  return `${none}${t('importNothingNewHint', floor)}`;
}

/** `symbol`, the currency symbol of the statement's account. */
export function printStatement(document: ImportDocument, symbol: string): void {
  if (document.transactions.length === 0) {
    logger.info(nothingNewMessage(document));
    return;
  }

  const table = newTable({
    head: [
      t('labelPrefix'),
      t('labelDate'),
      t('labelValue'),
      t('labelDescription'),
      t('labelCategory'),
      t('labelSuggestedDescription'),
      t('labelTags'),
      t('labelDuplicate'),
      t('labelCandidates'),
      t('labelAction'),
    ],
    style: { head: ['cyan'] },
  });
  for (const bankTransaction of document.transactions) {
    table.push([
      cell(bankTransaction.id),
      cell(bankTransaction.date),
      cell(bankTransaction.value, (value) => formatCurrency(value, symbol)),
      cell(bankTransaction.bankDescription),
      cell(categoryLabel(bankTransaction.suggestedCategory, bankTransaction.transferAccount)),
      cell(bankTransaction.suggestedDescription),
      listCell(bankTransaction.suggestedTagIds),
      cell(bankTransaction.duplicateOf),
      listCell(candidateLabels(bankTransaction)),
      actionLabel(bankTransaction),
    ]);
  }
  const { start, end } = document.statement;
  logger.header(
    document.source === 'summary'
      ? t('importListSummaryHeader', document.transactions.length, start ?? '-', end ?? '-')
      : t('importListStatementHeader', document.transactions.length, document.since ?? '-'),
  );
  console.log(table.toString());
  if (document.ai === 'unavailable') {
    logger.warning(t('warningAiUnavailable'));
  }
}

/** Each row an unreconciled group may already record, on stderr, so `--json` output on stdout stays clean. */
export function warnUnreconciledGroups(rows: readonly { id: string | null; unreconciledGroups?: string[] }[]): void {
  for (const { id, unreconciledGroups } of rows) {
    if (unreconciledGroups === undefined) continue;
    console.error(chalk.yellow('⚠'), t('importUnreconciledGroup', cell(id), unreconciledGroups.join(', ')));
  }
}

/** The group that records the row, then each candidate, the linked one marked. */
function candidateLabels(row: BankTransactionRow): string[] {
  const group = row.conciliatedGroup === undefined ? [] : [t('importCandidateAlreadyConciliated', row.conciliatedGroup)];
  return [...group, ...row.candidates.map((item) => {
    if (item.id !== row.entry) return String(item.id);
    return row.alreadyConciliated ? t('importCandidateAlreadyConciliated', item.id) : t('importCandidateLinked', item.id);
  })];
}

/** The default action; `import` without a category is the old `needs-category` state. */
function actionLabel(row: BankTransactionRow): string {
  return row.action === 'import' && row.category === null ? 'needs-category' : row.action;
}

/** The suggested category, then ` -> <account>` on a transfer, as the --edit line writes it. */
function categoryLabel(category: SuggestedCategory | null, transferAccount: string | null): string | null {
  if (category === null) return null;
  const label = category.name ?? String(category.id);
  const named = category.source === 'ai' ? `${label} (AI)` : label;
  return transferAccount === null ? named : `${named} -> ${transferAccount}`;
}
