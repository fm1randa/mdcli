import chalk from 'chalk';
import { fetchCategories, fetchTags } from '../../../lib/api.js';
import type { ReadCategory } from '../../../lib/api/registry-contract.js';
import { formatCurrency } from '../../../utils/currency.js';
import { logger } from '../../../utils/logger.js';
import { t } from '../../../lib/i18n/index.js';
import { cell, listCell } from '../../../utils/text.js';
import type { OverwrittenFields } from './candidates.js';
import { linkedIds, type OverwriteSource, type OverwrittenRun, type RunDocument } from './run-document.js';
import { settingNotes, settingOrigin } from './preferences.js';
import { newTable } from '../../../utils/table.js';

/** Category and tag names for the overwritten fields; contact, cost center and project stay ids. */
interface OverwrittenNames {
  categories: Map<number, string>;
  tags: Map<number, string>;
}

type ConciliatedItem = RunDocument['conciliated'][number];

const SKIP_REASONS = {
  duplicate: () => t('importSkipReasonDuplicate'),
  conciliated: () => t('importSkipReasonConciliated'),
  plan: () => t('importSkipReasonPlan'),
} satisfies Record<RunDocument['skipped'][number]['reason'], () => string>;

/** The summary of a run: statement, counts, and each item by action. */
export function printRun(
  run: OverwrittenRun,
  context: { accountName: string | null; symbol: string; categories: readonly ReadCategory[]; names: OverwrittenNames | null },
): void {
  const name = context.accountName ?? String(run.accountId);
  logger.header(
    run.dryRun
      ? t('importDryRunHeader', name, run.connectionAccount)
      : t('importRunHeader', name, run.connectionAccount)
  );
  const { start, end, balance } = run.statement;
  console.log(
    t('importStatementSummary', start ?? '-', end ?? '-', balance === null ? '-' : formatCurrency(balance, context.symbol)),
  );
  console.log(
    t('importCounts', run.imported.length, run.conciliated.length, run.rejected.length, run.skipped.length),
  );

  if (run.imported.length > 0) {
    const table = newTable({
      head: [t('labelPrefix'), t('labelDate'), t('labelValue'), t('labelDescription'), t('labelCategory'), t('labelTags'), t('labelStatus')],
      style: { head: ['cyan'] },
    });
    const categoryNames = new Map(context.categories.map((category) => [category.id, category.nome]));
    for (const item of run.imported) {
      table.push([
        item.prefix,
        item.date,
        formatCurrency(item.value, context.symbol),
        cell(item.description),
        transferLabel(categoryNames.get(item.categoryId) ?? String(item.categoryId), item.transferAccountId),
        listCell(item.tagIds),
        item.status === 'reconciled' ? t('statusReconciled') : t('statusScheduled'),
      ]);
    }
    logger.header(t('importNewEntriesHeader'));
    console.log(table.toString());
  }

  if (run.conciliated.length > 0) {
    const table = newTable({
      head: [
        t('labelPrefix'),
        t('labelEntry'),
        t('labelValueBefore'),
        t('labelValueAfter'),
        t('labelDescriptionBefore'),
        t('labelDescriptionAfter'),
      ],
      style: { head: ['cyan'] },
    });
    for (const item of run.conciliated) {
      table.push([
        item.prefix,
        linkedIds(item.link).join(', '),
        formatCurrency(item.before.value, context.symbol),
        formatCurrency(item.after.value, context.symbol),
        cell(item.before.description),
        cell(item.after.description),
      ]);
    }
    logger.header(t('importLinkedEntriesHeader'));
    console.log(table.toString());
    printOverwritten(run.conciliated, context.names);
    for (const note of overwriteNotes(run.overwrite)) logger.info(note);
  }

  if (run.rejected.length > 0) {
    logger.header(t('importRejectedHeader'));
    for (const item of run.rejected) console.log(`  ${item.prefix}`);
  }
  if (run.skipped.length > 0) {
    logger.header(t('importSkippedHeader'));
    for (const item of run.skipped) {
      console.log(`  ${item.prefix} (${SKIP_REASONS[item.reason]()})`);
    }
  }
  for (const note of settingNotes(run.settings)) logger.info(note);
  logger.info(t(run.settings.notes.value ? 'importSettingNotesOn' : 'importSettingNotesOff', settingOrigin(run.settings.notes.source)));
  if (run.dryRun) logger.info(t('importDryRunNote'));
}

/** Each linked Entry whose value becomes the bank's, on stderr, so `--json` output on stdout stays clean. */
export function warnValueChanges(run: RunDocument, symbol: string): void {
  for (const { prefix, link, before, after } of run.conciliated) {
    if (before.value === after.value) continue;
    const values = [formatCurrency(before.value, symbol), formatCurrency(after.value, symbol)] as const;
    console.error(chalk.yellow('⚠'), t('importValueChanges', prefix, linkedIds(link).join(', '), ...values));
  }
}

/**
 * Names for the summary of the fields `sobrescrever` replaces, or null when nothing is replaced.
 * Tags are fetched only when a side has one.
 */
export async function overwrittenNames(run: OverwrittenRun): Promise<OverwrittenNames | null> {
  const replaced = run.conciliated.filter((item) => item.link.kind === 'one' && item.link.wasReconciled === false);
  if (!run.overwrite.value || replaced.length === 0) return null;
  const hasTags = replaced.some((item) => (item.before.tagIds?.length ?? 0) + (item.after.tagIds?.length ?? 0) > 0);
  const [categories, tags] = await Promise.all([fetchCategories(), hasTags ? fetchTags() : Promise.resolve([])]);
  return {
    categories: new Map(categories.items.map((category) => [category.id, category.nome])),
    tags: new Map(tags.map((tag) => [tag.id, tag.nome])),
  };
}

/** The overwritten fields, in the web dialog's order. */
const FIELD_LABELS: readonly [keyof OverwrittenFields, () => string][] = [
  ['contactId', () => t('labelContact')],
  ['categoryId', () => t('labelCategory')],
  ['costCenterId', () => t('labelCostCenter')],
  ['projectId', () => t('labelProject')],
  ['tagIds', () => t('labelTags')],
  ['documentNumber', () => t('labelDocumentNumber')],
];

/** With `sobrescrever` on: each replaced field before and after, and why a reconciled Entry keeps them. */
function printOverwritten(items: readonly ConciliatedItem[], names: OverwrittenNames | null): void {
  // Only a single link previews the overwrite (`applyOverwrite`), so only it says whether it was reconciled.
  const singles = items.flatMap((item) => (item.link.kind === 'one' ? [{ item, link: item.link }] : []));
  const replaced = singles.filter(({ link }) => link.wasReconciled === false);
  for (const { item, link } of singles) {
    if (link.wasReconciled !== true) continue;
    logger.info(t('importReconciledKeepsFields', item.prefix, link.entryId));
  }
  if (replaced.length === 0) return;
  const table = newTable({
    head: [t('labelPrefix'), t('labelEntry'), t('labelField'), t('labelBefore'), t('labelAfter')],
    style: { head: ['cyan'] },
  });
  for (const { item, link } of replaced) {
    for (const [key, label] of FIELD_LABELS) {
      table.push([
        item.prefix,
        String(link.entryId),
        label(),
        fieldText(key, item.before[key], names),
        fieldText(key, item.after[key], names),
      ]);
    }
  }
  logger.header(t('importOverwrittenHeader'));
  console.log(table.toString());
}

function fieldText(key: keyof OverwrittenFields, value: OverwrittenFields[keyof OverwrittenFields] | undefined, names: OverwrittenNames | null): string {
  if (value === null || value === undefined) return cell(null);
  if (Array.isArray(value)) return listCell(value, (id) => names?.tags.get(id) ?? String(id));
  if (key === 'categoryId' && typeof value === 'number') return names?.categories.get(value) ?? String(value);
  return cell(String(value));
}



/**
 * What the overwrite toggle does to the linked Entries, in the web dialog's terms for a bank import:
 * "Atualizar os lançamentos não conciliados com as informações disponíveis no arquivo"
 * (partials/importacao__v2-importacao-confirmar.html, line 1, `tipoArquivo != 'ofx'`).
 */
function overwriteNotes(overwrite: OverwrittenRun['overwrite']): string[] {
  const fields = t('importOverwriteFields');
  return [
    overwrite.value
      ? t('importOverwriteOn', fields, origin(overwrite.valueSource))
      : t('importOverwriteOff', fields, origin(overwrite.valueSource)),
    overwrite.description
      ? t('importFillDescriptionOn', origin(overwrite.descriptionSource))
      : t('importFillDescriptionOff', origin(overwrite.descriptionSource)),
  ];
}

/** The provenance suffix of a note: empty for a flag, otherwise the saved preference. */
function origin(source: OverwriteSource): string {
  if (source === 'flag') return '';
  return t('importOverwritePreferenceOrigin');
}

/** A transfer's category with its other Account, as the --edit line writes it. */
function transferLabel(category: string, transferAccountId: number | null): string {
  return transferAccountId === null ? category : `${category} -> ${transferAccountId}`;
}
