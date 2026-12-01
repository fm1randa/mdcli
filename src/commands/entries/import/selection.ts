import type { Category } from '../../../types/index.js';
import { exitWithError } from '../../../utils/action.js';
import { t } from '../../../lib/i18n/index.js';
import { isPositiveSafeInteger, parseId } from '../../../utils/parse.js';
import { categoryCatalog, checkEntryCategory, type CategoryCatalog } from '../category.js';
import type { ExistingEntry, ImportCandidate } from './candidates.js';
import type { ImportDocument, BankTransactionRow, ImportPlanItem, ImportSelectionItem } from './document.js';
import {
  checkWrittenValue,
  emptyRun,
  failOnProblems,
  formatIds,
  label,
  linkedCandidate,
  matchPrefix,
  planConciliate,
  planConciliateGroup,
  planImport,
  planReject,
  reference,
  type RunDocument,
} from './plan.js';

/** An Entry id read for `conciliate`, or why it is not one: the caller has to handle both. */
type EntryIdRead = { entry: number } | { error: string };

/**
 * The Entry id a `--plan` (JSON number) or `--edit` (digits) file names for `conciliate`.
 * Both files check it here, so 0 or an id past 2^53 is refused instead of read as "no entry".
 */
export function readEntryId(input: number | string): EntryIdRead {
  const entry = typeof input === 'number' ? (isPositiveSafeInteger(input) ? input : undefined) : parseId(input);
  if (entry !== undefined) return { entry };
  return { error: t('errorEntryIdNotEntry', input) };
}

/**
 * The same refusal as `entries create` for an inactive category, plus no unknown ids.
 * A transfer category is checked by the plan, which knows whether the item names a transfer Account.
 * The catalog is read once for every category of the run.
 */
async function checkImportCategory(
  input: string,
  catalog: CategoryCatalog,
): Promise<Category | { error: string }> {
  const checked = await checkEntryCategory(input, catalog);
  if ('error' in checked) return checked;
  const category = (await catalog()).find((item) => item.id === checked.id);
  if (category === undefined) {
    return { error: t('errorUnknownCategoryForEntry', input) };
  }
  return category;
}

/** `checkImportCategory` for --ids, which never names a transfer Account: exits on the first refusal. */
export async function importCategory(input: string): Promise<Category> {
  const checked = await checkImportCategory(input, categoryCatalog());
  if ('error' in checked) exitWithError(checked.error);
  if (checked.tipo === 't') exitWithError(t('errorImportTransferCategory', checked.nome, checked.id));
  return checked;
}

/**
 * Each distinct category of the selection, by the identifier written in it, and one
 * problem per item whose category is refused. Items with a refused category are left out of `categories`.
 */
export async function selectionCategories(
  items: readonly ImportSelectionItem[],
  catalog: CategoryCatalog = categoryCatalog(),
): Promise<{ categories: Map<string, Category>; problems: string[] }> {
  const categories = new Map<string, Category>();
  const refused = new Map<string, string>();
  const problems: string[] = [];
  for (const item of items) {
    const input = item.category;
    if (input === null) continue;
    if (!categories.has(input) && !refused.has(input)) {
      const checked = await checkImportCategory(input, catalog);
      if ('error' in checked) refused.set(input, checked.error);
      else categories.set(input, checked);
    }
    const error = refused.get(input);
    if (error !== undefined) problems.push(`${item.id}: ${error}`);
  }
  return { categories, problems };
}

/**
 * The run for a hand-made selection (`--plan` and `--edit` both end here). Each item says its
 * action, so an explicit `import` of a duplicate is imported and nothing is linked unless the
 * item says `conciliate`. Any invalid item fails the whole batch with a `PlanError` listing
 * every problem, before anything is printed or written.
 */
export function planSelection(
  document: ImportDocument,
  items: readonly ImportPlanItem[],
  options: SelectionOptions & { dryRun: boolean; source: string },
): RunDocument {
  const run = emptyRun(document, options.dryRun);
  const problems: string[] = [];
  const seen = new Map<BankTransactionRow, string>();
  for (const item of items) {
    if (item.id === null) {
      problems.push(t('errorPlanIdMustBeString'));
      continue;
    }
    const row = matchPrefix(document.transactions, item.id, options.source);
    if (typeof row === 'string') {
      problems.push(row);
      continue;
    }
    const earlier = seen.get(row);
    if (earlier !== undefined) {
      problems.push(t('errorSelectedTwice', label(row), earlier, item.id));
      continue;
    }
    seen.set(row, item.id);
    const problem = checkWrittenValue(row, item.value ?? undefined) ?? planItem(row, item, options, run);
    if (problem !== null) problems.push(`${label(row)}: ${problem}`);
  }
  failOnProblems(problems);
  return run;
}

interface SelectionOptions {
  categories: ReadonlyMap<string, Category>;
  /** Each item's `transferAccount`, resolved by `selectionTransferAccounts`. */
  transferAccounts: ReadonlyMap<string, number>;
  today: string;
  /** How to name the Entry when `conciliate` has no automatically linked one, in the source's syntax. */
  entryHint: (prefix: string) => string;
  /** Every Entry `conciliate` may name for the row: its candidates and the Reconciled ones they hide. */
  linkable: (row: BankTransactionRow) => readonly ImportCandidate[];
  /**
   * "Salvar descrição original como Observações" (`importArq.obs`) for this run. The web sends a linked
   * item's `observacoes` only with it on (`g()`, mdb.js 21121-21124), so notes on `conciliate` need it.
   */
  notesSetting: boolean;
  /** Each tag the selection names, by the identifier written in it, resolved by `selectionTags`. */
  tags: ReadonlyMap<string, number>;
  /** Every Entry of the search window: a group may name any of them, as the web's conciliation list shows them all. */
  existing: ReadonlyMap<number, ExistingEntry>;
}

function planItem(row: BankTransactionRow, item: ImportPlanItem, options: SelectionOptions, run: RunDocument): string | null {
  const notes = item.notes ?? undefined;
  if (notes !== undefined && item.action !== 'import' && item.action !== 'conciliate') {
    return t('errorNotesOnlyImportOrConciliate');
  }
  // On a link the web sends the bank row's own tags (`g()`, mdb.js 21118), never the edited ones.
  if (item.tags !== null && item.action !== 'import') return t('errorTagsOnlyImport');
  switch (item.action) {
    case 'skip':
      run.skipped.push({ ...reference(row), reason: 'plan' });
      return null;
    case 'reject':
      return planReject(row, run);
    case 'conciliate':
      if (notes !== undefined && !options.notesSetting) return t('errorConciliateNotesNeedSetting');
      if (item.entries !== null) return planGroup(row, item.entries, options, run, notes);
      return planLink(row, { entryId: item.entry ?? undefined, notes }, options, run);
    case 'import': {
      // Only the automatically linked Entry already records it; another candidate is linked by hand or not at all.
      const linked = linkedCandidate(row);
      if (linked !== null) {
        return t('errorEntryAlreadyRecords', linked.id);
      }
      const category = item.category === null ? null : (options.categories.get(item.category) ?? null);
      return planImport(row, {
        category,
        today: options.today,
        value: item.value ?? undefined,
        description: item.description ?? undefined,
        transferAccountId: item.transferAccount === null ? undefined : options.transferAccounts.get(item.transferAccount),
        notes,
        // Two identifiers of one tag send it once.
        tagIds: item.tags === null ? undefined : [...new Set(item.tags.flatMap((tag) => options.tags.get(tag) ?? []))],
      }, run);
    }
  }
}

/** A `conciliate` that names several Entries: each one of the search window, then the web's `agrupar`. */
function planGroup(
  row: BankTransactionRow,
  ids: readonly number[],
  options: SelectionOptions,
  run: RunDocument,
  notes: string | undefined,
): string | null {
  const unknown = ids.filter((id) => !options.existing.has(id));
  if (unknown.length > 0) return t('errorGroupEntryNotFound', unknown.join(', '));
  const entries = ids.flatMap((id) => options.existing.get(id)?.candidate ?? []);
  return planConciliateGroup(row, entries, run, notes);
}

function planLink(
  row: BankTransactionRow,
  { entryId, notes }: { entryId?: number; notes?: string },
  options: SelectionOptions,
  run: RunDocument,
): string | null {
  if (entryId !== undefined) {
    // Like the web with "carregar conciliados": a Reconciled Entry hidden from the candidates may be named.
    const entry = options.linkable(row).find((candidate) => candidate.id === entryId);
    if (entry === undefined) {
      const known = row.candidates.length === 0
        ? t('importNoCandidates')
        : t('importCandidatesList', formatIds(row.candidates));
      return t('errorEntryNotCandidate', entryId, known);
    }
    return planConciliate(row, entry, run, notes);
  }
  const linked = linkedCandidate(row);
  if (linked !== null) return planConciliate(row, linked, run, notes);
  if (row.candidates.length === 0) return t('errorNoEntryMatches');
  const count = row.candidates.length;
  return t('errorEntriesMayMatch', count, formatIds(row.candidates), options.entryHint(label(row)));
}
