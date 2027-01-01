import { isCalendarDate } from '../../../lib/dates.js';
import type { ReadCategory } from '../../../lib/api/registry-contract.js';
import { roundToCents, toCents } from '../../../utils/currency.js';
import { t } from '../../../lib/i18n/index.js';
import { missingRequiredFields } from '../../../lib/required-entry-fields.js';
import type { UsageSettings } from '../../../lib/usage-settings.js';
import type { ImportCandidate } from './candidates.js';
import { typeForSign } from '../type.js';
import type { ImportDocument, BankTransactionRow } from './document.js';
import { emptyRun, failOnProblems, label, linkedIds, reference, type LinkedGroup, type RunDocument } from './run-document.js';

export interface RunSelection {
  /** Bank Transactions picked with --ids. They get `category`. */
  toImport: BankTransactionRow[];
  /** Bank Transactions picked with --reject. */
  rejects: BankTransactionRow[];
  category: ReadCategory | null;
  includeDuplicates: boolean;
  /** Local calendar day. On or before it is Reconciled; after it, Scheduled. */
  today: string;
  dryRun: boolean;
  required: ImportRequirements;
}

/** What the required-fields rule reads of the run: the account's usage settings, and whether it is a credit card. */
export interface ImportRequirements {
  settings: UsageSettings;
  isCard: boolean;
}

/**
 * Decide the action for each selected Bank Transaction and validate the whole batch.
 * Any invalid item throws, listing every problem, before anything is printed or written.
 */
export function planRun(document: ImportDocument, selection: RunSelection): RunDocument {
  const run = emptyRun(document, selection.dryRun);
  const problems: string[] = [];
  for (const row of selection.toImport) {
    const problem = planSelected(row, selection, run);
    if (problem !== null) problems.push(`${label(row)}: ${problem}`);
  }
  for (const row of selection.rejects) {
    const problem = planReject(row, run);
    if (problem !== null) problems.push(`${label(row)}: ${problem}`);
  }
  failOnProblems(problems);
  return run;
}

const noBankDate = (): string => t('importNoBankDate');
const zeroValue = (): string => t('importZeroValue');

/** The row's bank date when it is a calendar day; otherwise null. */
function bankDate(row: BankTransactionRow): string | null {
  return row.date !== null && isCalendarDate(row.date) ? row.date : null;
}

/** A written value may only flip the sign of the bank value. */
export function checkWrittenValue(row: BankTransactionRow, value: number | undefined): string | null {
  if (value === undefined || row.value === null) return null;
  if (toCents(value) === toCents(row.value)) return null;
  return t('errorWrittenValue', value, row.value);
}

export function planReject(row: BankTransactionRow, run: RunDocument): string | null {
  const placed = alreadyPlaced(row, run);
  if (placed !== null) return placed;
  // The commit dates each page by its latest bank date, rejects included.
  if (bankDate(row) === null) return noBankDate();
  run.rejected.push(reference(row));
  return null;
}

/** The candidate the web linked on its own, or null. */
export function linkedCandidate(row: BankTransactionRow): ImportCandidate | null {
  return row.candidates.find((candidate) => candidate.id === row.entry) ?? null;
}

/**
 * Links the row to `entry`. The server gives the Entry the bank value whatever `sobrescrever` says (#553);
 * only a card's candidates can have another one. `after` keeps the description until `applyOverwrite`.
 * `notes`, when the plan writes them, replace the linked item's `observacoes`.
 */
export function planConciliate(
  row: BankTransactionRow,
  entry: ImportCandidate,
  run: RunDocument,
  notes?: string,
): string | null {
  const placed = alreadyPlaced(row, run);
  if (placed !== null) return placed;
  if (bankDate(row) === null) return noBankDate();
  if (row.value === 0) return zeroValue();
  // Two single links to one Entry stay as they were; a group never shares its Entries.
  const reused = groupedEntry(run, [entry.id], true);
  if (reused !== null) return reused;
  run.conciliated.push({
    ...reference(row),
    link: { kind: 'one', entryId: entry.id },
    before: { value: entry.value, description: entry.description },
    after: { value: row.value ?? entry.value, description: entry.description },
    ...(notes === undefined ? {} : { notes }),
  });
  return null;
}

/**
 * Links the row to several Entries at once, as the web's `agrupar`: the web accepts the group only when
 * the values add up to the bank value (`nt`, mdb.js 22085-22089). `before` and `after` carry the sum.
 */
export function planConciliateGroup(
  row: BankTransactionRow,
  entries: LinkedGroup,
  run: RunDocument,
  notes?: string,
): string | null {
  const placed = alreadyPlaced(row, run);
  if (placed !== null) return placed;
  if (bankDate(row) === null) return noBankDate();
  if (row.value === null || row.value === 0) return zeroValue();
  const reused = groupedEntry(run, entries.map((entry) => entry.candidate.id), false);
  if (reused !== null) return reused;
  // Signed, as the web adds the values: Entries of the other sign do not make up the bank value.
  const sum = roundToCents(entries.reduce((total, entry) => total + entry.candidate.value, 0));
  if (sum !== roundToCents(row.value)) return t('errorGroupSum', sum.toFixed(2), row.value.toFixed(2));
  const kept = { value: sum, description: null };
  run.conciliated.push({
    ...reference(row),
    link: { kind: 'group', entries },
    before: kept,
    after: { ...kept },
    ...(notes === undefined ? {} : { notes }),
  });
  return null;
}

/** An Entry already linked in this run, by another row: the web moves it, so a plan may not name it twice. */
function groupedEntry(run: RunDocument, ids: readonly number[], groupsOnly: boolean): string | null {
  for (const item of run.conciliated) {
    if (groupsOnly && item.link.kind !== 'group') continue;
    const linked = linkedIds(item.link);
    const shared = ids.find((id) => linked.includes(id));
    if (shared !== undefined) return t('errorEntryLinkedTwice', shared, item.prefix);
  }
  return null;
}

/** One bank transaction belongs to one bucket. A second disposition is not a state. */
function alreadyPlaced(row: BankTransactionRow, run: RunDocument): string | null {
  const integrationId = row.integrationId;
  if (integrationId === null || integrationId === '') return null;
  const placed = run.imported.some((item) => item.integrationId === integrationId)
    || run.conciliated.some((item) => item.integrationId === integrationId)
    || run.rejected.some((item) => item.integrationId === integrationId)
    || run.skipped.some((item) => item.integrationId === integrationId);
  return placed ? t('errorRowAlreadyPlaced', label(row)) : null;
}

/** Adds the item to `run`, or returns why it cannot be part of the batch. */
function planSelected(row: BankTransactionRow, selection: RunSelection, run: RunDocument): string | null {
  const placed = alreadyPlaced(row, run);
  if (placed !== null) return placed;
  const linked = linkedCandidate(row);
  if (linked !== null) return planConciliate(row, linked, run);
  if (row.conciliatedGroup !== undefined) {
    run.skipped.push({ ...reference(row), reason: 'conciliated' });
    return null;
  }
  // An unlinked candidate is only a hint: it is linked by hand (conciliate with its id), never blocks import.
  if (row.duplicateOf !== null && !selection.includeDuplicates) {
    run.skipped.push({ ...reference(row), reason: 'duplicate' });
    return null;
  }
  return planImport(row, { category: selection.category, today: selection.today, required: selection.required }, run);
}

export interface ImportChoice {
  category: ReadCategory | null;
  /** Local calendar day. On or before it is Reconciled; after it, Scheduled. */
  today: string;
  required: ImportRequirements;
  /** Replaces the bank value. Only the sign may differ (`checkWrittenValue`). */
  value?: number;
  /** Replaces the suggested description. */
  description?: string;
  /** The other Account: the row is written as a transfer, with a transfer category. */
  transferAccountId?: number | null;
  /** Replaces the Entry's `observacoes`. */
  notes?: string;
  /** Replaces the suggested tags. */
  tagIds?: number[] | null;
}

/** Adds a new Entry for the row to `run`, or returns why it cannot be created. */
export function planImport(row: BankTransactionRow, choice: ImportChoice, run: RunDocument): string | null {
  const placed = alreadyPlaced(row, run);
  if (placed !== null) return placed;
  const category = choice.category;
  if (category === null) return t('importNoCategory');
  const date = bankDate(row);
  if (date === null) return noBankDate();
  if (row.value === null) return t('importNoBankValue');
  if (row.value === 0) return zeroValue();
  const value = choice.value ?? row.value;
  const transferAccountId = choice.transferAccountId ?? null;
  const problem = (transferAccountId === null ? categoryProblem(category, value) : transferCategoryProblem(category))
    ?? requiredFieldsProblem(choice.required, transferAccountId === null ? typeForSign(value) : 't');
  if (problem !== null) return problem;
  run.imported.push({
    ...reference(row),
    date,
    value,
    description: choice.description ?? row.suggestedDescription ?? row.description,
    categoryId: category.id,
    tagIds: choice.tagIds ?? row.suggestedTagIds,
    status: date <= choice.today ? 'reconciled' : 'scheduled',
    transferAccountId,
    ...(choice.notes === undefined ? {} : { notes: choice.notes }),
    ...(row.unreconciledGroups === undefined ? {} : { unreconciledGroups: row.unreconciledGroups }),
  });
  return null;
}

/**
 * The import writes none of the fields the usage settings can require (the commit sends no contact,
 * center, payment method or project), so the web's row check (mdb.js 22106-22116) fails on every
 * Entry a setting requires one of, and the web does not import it.
 */
function requiredFieldsProblem(required: ImportRequirements, tipo: 'd' | 'r' | 't'): string | null {
  const missing = missingRequiredFields(required.settings, {}, { tipo, isCard: required.isCard }, 'import');
  if (missing.length === 0) return null;
  return t('errorImportRequiredFields', missing.map(({ setting }) => setting).join(', '));
}

/** An expense or income: the category's tipo must match the sign, and a transfer category needs the other Account. */
function categoryProblem(category: ReadCategory, value: number): string | null {
  if (category.tipo === 'd' && value > 0) return t('errorCategoryExpenseNegative', category.nome);
  if (category.tipo === 'r' && value < 0) return t('errorCategoryIncomePositive', category.nome);
  if (category.tipo === 't') return t('errorCategoryIsTransfer', category.nome);
  return null;
}

/** A transfer takes a transfer category, as the web forces one (mdb.js 20842-20844). */
function transferCategoryProblem(category: ReadCategory): string | null {
  return category.tipo === 't' ? null : t('errorTransferNeedsTransferCategory', category.nome);
}

export function formatIds(candidates: readonly { id: number }[]): string {
  return candidates.map((candidate) => candidate.id).join(', ');
}
