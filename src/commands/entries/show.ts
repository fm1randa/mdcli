import chalk from 'chalk';
import { exitWithError } from '../../utils/action.js';
import { t } from '../../lib/i18n/index.js';
import { fetchAccounts, fetchEntry, fetchRawEntry } from '../../lib/api.js';
import { normalizeEntry } from '../../lib/normalize.js';
import { formatStatus, formatType } from './format.js';
import { formatCurrency } from '../../utils/currency.js';
import { entrySymbol, loadGoalNamesFor, loadNames, nameOf, tagNames } from './names.js';
import { parseEntryId } from './entry-id.js';
import { UnknownValue, whenKnown } from '../../lib/unknown-value.js';
import { cell, listCell } from '../../utils/text.js';

interface ShowOptions {
  json?: boolean;
  raw?: boolean;
}

const REPETITION_LABELS = { single: 'repetitionSingle', installment: 'repetitionInstallment', fixed: 'repetitionFixed' } as const;

export async function showAction(id: string, options: ShowOptions): Promise<void> {
  const entryId = parseEntryId(id);
  if (options.json && options.raw) {
    exitWithError(t('errorJsonOrRaw'));
  }

  if (options.raw) {
    console.log(JSON.stringify(await fetchRawEntry(entryId), null, 2));
    return;
  }
  const normalized = normalizeEntry(await fetchEntry(entryId));
  const goals = await loadGoalNamesFor([normalized]);
  const entry = { ...normalized, savingsGoalName: whenKnown(normalized.savingsGoalId, (goalId) => (goalId == null ? null : goals.get(goalId) ?? null)) };
  if (options.json) {
    console.log(JSON.stringify(entry, null, 2));
    return;
  }

  const accounts = (await fetchAccounts()).items;
  const names = await loadNames({ tags: !(entry.tagIds instanceof UnknownValue) && entry.tagIds.length > 0, accounts });
  const symbol = await entrySymbol(entry.accountId, accounts);
  const repetition = whenKnown(entry.repetition, (kind) => t(REPETITION_LABELS[kind]) + (kind === 'installment' ? ` (${String(entry.installment)})` : ''));
  const rows: [string, string][] = [
    [t('labelId'), cell(entry.id)],
    [t('labelDescription'), cell(entry.description)],
    [t('labelValue'), cell(entry.value, (value) => formatCurrency(value, symbol))],
    [t('labelType'), cell(entry.type, formatType)],
    [t('labelStatus'), cell(entry.status, formatStatus)],
    [t('labelPlannedDate'), cell(entry.date)],
    [t('labelEffectiveDate'), cell(entry.effectiveDate)],
    [t('labelCompetenceDate'), cell(entry.competenceDate)],
    [t('labelAccount'), cell(entry.accountId, (id) => String(nameOf(names.accounts, id)))],
    [t('labelTransferAccount'), cell(entry.transferAccountId, (id) => String(nameOf(names.accounts, id)))],
    [t('labelSavingsGoal'), cell(entry.savingsGoalId, (id) => String(entry.savingsGoalName ?? id))],
    [t('labelCategory'), cell(entry.categoryId, (id) => String(nameOf(names.categories, id)))],
    [t('labelTags'), listCell(whenKnown(entry.tagIds, (ids) => tagNames(names, ids)))],
    [t('labelRepetition'), cell(repetition)],
    [t('labelSeries'), cell(entry.seriesId)],
    [t('labelDocumentNumber'), cell(entry.documentNumber)],
    [t('labelNotes'), cell(entry.notes || null)],
  ];
  for (const [label, value] of rows) {
    console.log(`  ${chalk.gray(`${label}:`)} ${value}`);
  }
}
