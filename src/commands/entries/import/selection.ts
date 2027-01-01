import type { ReadCategory } from '../../../lib/api/registry-contract.js';
import { exitWithError } from '../../../utils/action.js';
import { t } from '../../../lib/i18n/index.js';
import { isPositiveSafeInteger, parseId } from '../../../utils/parse.js';
import { categoryCatalog, checkEntryCategory, type CategoryCatalog } from '../category.js';
import type { ExistingEntry, ImportCandidate } from './candidates.js';
import { takesKey, type ImportDocument, type BankTransactionRow, type EntryGroup, type ImportSelectionItem } from './document.js';
import {
  checkWrittenValue,
  formatIds,
  linkedCandidate,
  planConciliate,
  planConciliateGroup,
  planImport,
  planReject,
  type ImportRequirements,
} from './plan.js';
import { matchPrefix } from './prefix.js';
import { cardTransferProblem } from '../create-transfer.js';
import { resolveEach } from './resolve-each.js';
import type { ResolvedPlanItem, ResolvedSelection } from './resolved-selection.js';
import { emptyRun, failOnProblems, label, reference, type RunDocument } from './run-document.js';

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
 * The category of --ids, which never names a transfer Account: the same refusals as `entries create`
 * (src/lib/reference.ts), plus a transfer category. Exits on the first refusal.
 */
export async function importCategory(input: string): Promise<ReadCategory> {
  const checked = await checkEntryCategory(input);
  if ('error' in checked) exitWithError(checked.error);
  if (checked.record.tipo === 't') exitWithError(t('errorImportTransferCategory', checked.record.nome, checked.record.id));
  return checked.record;
}

/**
 * Each distinct category of the selection, by the identifier written in it, and one
 * problem per item whose category is refused. Items with a refused category are left out of `categories`.
 */
export async function selectionCategories(
  items: readonly Pick<ImportSelectionItem, 'id' | 'category'>[],
  catalog: CategoryCatalog = categoryCatalog(),
): Promise<{ categories: Map<string, ReadCategory>; problems: string[] }> {
  const { resolved, problems } = await resolveEach(items, (item) => (item.category === null ? [] : [item.category]), async (input) => {
    const checked = await checkEntryCategory(input, catalog);
    return 'error' in checked ? checked : { value: checked.record };
  });
  return { categories: resolved, problems };
}

/**
 * The run for a hand-made selection (`--plan` and `--edit` both end here), from its resolved items.
 * Each item says its action, so an explicit `import` of a duplicate is imported and nothing is linked
 * unless the item says `conciliate`. Any invalid item, and any identifier the resolution refused, fails
 * the whole batch with a `PlanError` listing every problem, before anything is printed or written.
 */
export function planSelection(
  document: ImportDocument,
  selection: Pick<ResolvedSelection, 'items' | 'problems'>,
  options: SelectionOptions & { dryRun: boolean; source: string },
): RunDocument {
  const run = emptyRun(document, options.dryRun);
  const problems = [...selection.problems];
  const seen = new Map<BankTransactionRow, string>();
  const context: ItemContext = { ...options, search: document.search };
  for (const item of selection.items) {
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
    const problem = checkWrittenValue(row, item.value ?? undefined) ?? planItem(row, item, context, run);
    if (problem !== null) problems.push(`${label(row)}: ${problem}`);
  }
  failOnProblems(problems);
  return run;
}

interface SelectionOptions {
  today: string;
  required: ImportRequirements;
  /** How to name the Entry when `conciliate` has no automatically linked one, in the source's syntax. */
  entryHint: (prefix: string) => string;
  /** Every Entry `conciliate` may name for the row: its candidates and the Reconciled ones they hide. */
  linkable: (row: BankTransactionRow) => readonly ImportCandidate[];
  /**
   * "Salvar descrição original como Observações" (`importArq.obs`) for this run. The web sends a linked
   * item's `observacoes` only with it on (`g()`, mdb.js 21121-21124), so notes on `conciliate` need it.
   */
  notesSetting: boolean;
  /** Every Entry of the search window: a group may name any of them, as the web's conciliation list shows them all. */
  existing: ReadonlyMap<number, ExistingEntry>;
}

/** The options of one item: the selection's, plus the search window the run loaded its candidates from. */
interface ItemContext extends SelectionOptions {
  search: ImportDocument['search'];
}

function planItem(row: BankTransactionRow, item: ResolvedPlanItem, options: ItemContext, run: RunDocument): string | null {
  const notes = item.notes ?? undefined;
  if (notes !== undefined && !takesKey(item.action, 'notes')) {
    return t('errorNotesOnlyImportOrConciliate');
  }
  // On a link the web sends the bank row's own tags (`g()`, mdb.js 21118), never the edited ones.
  if (item.tags !== null && !takesKey(item.action, 'tags')) return t('errorTagsOnlyImport');
  switch (item.action) {
    case 'skip':
      run.skipped.push({ ...reference(row), reason: 'plan' });
      return null;
    case 'reject':
      return planReject(row, run);
    case 'conciliate':
      if (notes !== undefined && !options.notesSetting) return t('errorConciliateNotesNeedSetting');
      if (item.link.kind === 'group') return planGroup(row, item.link.entries, options, run, notes);
      return planLink(row, { entryId: item.link.kind === 'one' ? item.link.entry : undefined, notes }, options, run);
    case 'import': {
      // Only the automatically linked Entry already records it; another candidate is linked by hand or not at all.
      const linked = linkedCandidate(row);
      if (linked !== null) {
        return t('errorEntryAlreadyRecords', linked.id);
      }
      if (row.conciliatedGroup !== undefined) return t('errorGroupAlreadyRecords', row.conciliatedGroup);
      const value = item.value ?? row.value;
      // Money out to a card goes as any other outgoing transfer, with no invoice date and no plastico (`v()`, mdb.js 21039-21097).
      const problem = item.transferAccount === null || value === null
        ? null
        : cardTransferProblem({ op: 'import', statementIsCard: options.required.isCard, other: item.transferAccount, value });
      if (problem !== null) return problem;
      return planImport(row, {
        category: item.category,
        today: options.today,
        required: options.required,
        value: item.value ?? undefined,
        description: item.description ?? undefined,
        transferAccountId: item.transferAccount?.id,
        notes,
        tagIds: item.tags,
      }, run);
    }
  }
}

/** A `conciliate` that names several Entries: each one of the search window, then the web's `agrupar`. */
function planGroup(
  row: BankTransactionRow,
  ids: EntryGroup,
  options: SelectionOptions,
  run: RunDocument,
  notes: string | undefined,
): string | null {
  const entries: ExistingEntry[] = [];
  const unknown: number[] = [];
  for (const id of ids) {
    const entry = options.existing.get(id);
    if (entry === undefined) unknown.push(id);
    else entries.push(entry);
  }
  const [first, ...others] = entries;
  if (unknown.length > 0 || first === undefined) return t('errorGroupEntryNotFound', unknown.join(', '));
  return planConciliateGroup(row, [first, ...others], run, notes);
}

/** The window the run searched for candidates, and how to search another one. */
function searchHint({ from, to }: ImportDocument['search']): string {
  if (from === null && to === null) return t('importSearchWindowNone');
  return t('importSearchWindowUsed', from ?? '?', to ?? '?');
}

function planLink(
  row: BankTransactionRow,
  { entryId, notes }: { entryId?: number; notes?: string },
  options: ItemContext,
  run: RunDocument,
): string | null {
  if (entryId !== undefined) {
    // Like the web with "carregar conciliados": a Reconciled Entry hidden from the candidates may be named.
    const entry = options.linkable(row).find((candidate) => candidate.id === entryId);
    if (entry === undefined) {
      const known = row.candidates.length === 0
        ? t('importNoCandidates')
        : t('importCandidatesList', formatIds(row.candidates));
      return t('errorEntryNotCandidate', entryId, known, searchHint(options.search));
    }
    return planConciliate(row, entry, run, notes);
  }
  const linked = linkedCandidate(row);
  if (linked !== null) return planConciliate(row, linked, run, notes);
  if (row.conciliatedGroup !== undefined) return t('errorGroupAlreadyRecords', row.conciliatedGroup);
  if (row.candidates.length === 0) return t('errorNoEntryMatches');
  const count = row.candidates.length;
  return t('errorEntriesMayMatch', count, formatIds(row.candidates), options.entryHint(label(row)));
}
