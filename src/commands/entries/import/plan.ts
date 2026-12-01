import { isCalendarDate } from '../../../lib/dates.js';
import type { Category } from '../../../types/index.js';
import { roundToCents, toCents } from '../../../utils/currency.js';
import { t } from '../../../lib/i18n/index.js';
import type { ImportCandidate, OverwrittenFields } from './candidates.js';
import type { ImportDocument, BankTransactionRow } from './document.js';
import { reportedSettings, DEFAULT_PREFERENCES, type ImportSettings } from './preferences.js';

interface RunReference {
  integrationId: string;
  prefix: string;
}

interface ImportedItem extends RunReference {
  date: string;
  value: number;
  description: string | null;
  categoryId: number;
  tagIds: number[];
  status: 'reconciled' | 'scheduled';
  /** The other Account of a transfer; null for an expense or income. */
  transferAccountId: number | null;
  /** Set only when `--plan` or `--edit` writes the notes: the Entry's `observacoes`. */
  notes?: string;
}

/** A linked Entry's side. With `sobrescrever` on (`applyOverwrite`), also the fields it replaces. */
type LinkedSide = { value: number; description: string | null } & Partial<OverwrittenFields>;

interface ConciliatedItem extends RunReference {
  entryId: number;
  /** Set only with `sobrescrever` on: whether the linked Entry was already reconciled before this run. */
  wasReconciled?: boolean;
  before: LinkedSide;
  after: LinkedSide;
  /** Set only when `--plan` or `--edit` writes the notes: the linked item's `observacoes`. */
  notes?: string;
  /** Set only when the row links several Entries (the web's `agrupar`): every id, `entryId` first. */
  group?: number[];
}

/** Where an overwrite toggle came from: a flag, the saved web preference, or the web default. */
export type OverwriteSource = 'preferences' | 'default' | 'flag';

/**
 * The two overwrite toggles and the origin of each. `value` is the web's `s` (sobrescrever),
 * `description` is `sd` (sobrescreverDescr); they are independent, so each keeps its own source.
 */
export interface Overwrite {
  value: boolean;
  description: boolean;
  valueSource: OverwriteSource;
  descriptionSource: OverwriteSource;
}

/** What `entries import run` would write (dry run) or wrote. */
export interface RunDocument {
  dryRun: boolean;
  accountId: number;
  connectionAccount: number;
  statement: ImportDocument['statement'];
  overwrite: Overwrite;
  /** The linking mode, rules, AI and notes settings the run followed, each with its source. */
  settings: ImportSettings;
  imported: ImportedItem[];
  conciliated: ConciliatedItem[];
  rejected: RunReference[];
  skipped: (RunReference & { reason: 'duplicate' | 'plan' })[];
  markImportedError: string | null;
}

export interface RunSelection {
  /** Bank Transactions picked with --ids. They get `category`. */
  toImport: BankTransactionRow[];
  /** Bank Transactions picked with --reject. */
  rejects: BankTransactionRow[];
  category: Category | null;
  includeDuplicates: boolean;
  /** Local calendar day. On or before it is Reconciled; after it, Scheduled. */
  today: string;
  dryRun: boolean;
}

/**
 * Each selected prefix to the one Bank Transaction whose integrationId starts with it, ignoring case.
 * A prefix that matches none, or more than one, is added to `problems`: it fails the whole run.
 */
export function pickBankTransactions(
  bankTransactions: readonly BankTransactionRow[],
  prefixes: readonly string[],
  flag: string,
  problems: string[],
): BankTransactionRow[] {
  const picked: BankTransactionRow[] = [];
  for (const prefix of prefixes) {
    const match = matchPrefix(bankTransactions, prefix, flag);
    if (typeof match === 'string') problems.push(match);
    else if (!picked.includes(match)) picked.push(match);
  }
  return picked;
}

export function unmatchedPrefix(prefix: string, flag: string): string {
  return t('importPrefixNoMatch', flag, prefix);
}

/** The one Bank Transaction whose integrationId starts with `prefix` (ignoring case), or why there is not one. */
export function matchPrefix(
  bankTransactions: readonly BankTransactionRow[],
  prefix: string,
  flag: string,
): BankTransactionRow | string {
  const head = prefix.toLowerCase();
  const matches = bankTransactions.filter((row) => row.integrationId?.toLowerCase().startsWith(head) === true);
  if (matches.length === 0) return unmatchedPrefix(prefix, flag);
  if (matches.length > 1) return t('importPrefixManyMatches', flag, prefix, matches.length);
  return matches[0];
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

/** A run with nothing in it yet, with the web default overwrite until `applyOverwrite` reads the preference. */
export function emptyRun(document: ImportDocument, dryRun: boolean): RunDocument {
  return {
    dryRun,
    accountId: document.account.id,
    connectionAccount: document.connection.connectionAccount,
    statement: document.statement,
    overwrite: { value: false, description: false, valueSource: 'default', descriptionSource: 'default' },
    settings: reportedSettings(DEFAULT_PREFERENCES),
    imported: [],
    conciliated: [],
    rejected: [],
    skipped: [],
    markImportedError: null,
  };
}

/** The batch is invalid. `problems` has one line per item, each starting with its prefix. */
export class PlanError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(t('errorNothingImported', problems.join('\n')));
  }
}

/** One message for the whole batch, so every problem is fixed in one pass. */
export function failOnProblems(problems: readonly string[]): void {
  if (problems.length > 0) throw new PlanError(problems);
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
 * Links the row to `entry`. `after` keeps the Entry's value and description until `applyOverwrite`.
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
  const kept = { value: entry.value, description: entry.description };
  run.conciliated.push({
    ...reference(row),
    entryId: entry.id,
    before: kept,
    after: { ...kept },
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
  entries: readonly ImportCandidate[],
  run: RunDocument,
  notes?: string,
): string | null {
  const placed = alreadyPlaced(row, run);
  if (placed !== null) return placed;
  if (bankDate(row) === null) return noBankDate();
  if (row.value === null || row.value === 0) return zeroValue();
  const ids = entries.map((entry) => entry.id);
  const reused = groupedEntry(run, ids, false);
  if (reused !== null) return reused;
  // Signed, as the web adds the values: Entries of the other sign do not make up the bank value.
  const sum = roundToCents(entries.reduce((total, entry) => total + entry.value, 0));
  if (sum !== roundToCents(row.value)) return t('errorGroupSum', sum.toFixed(2), row.value.toFixed(2));
  const kept = { value: sum, description: null };
  run.conciliated.push({
    ...reference(row),
    entryId: ids[0],
    group: ids,
    before: kept,
    after: { ...kept },
    ...(notes === undefined ? {} : { notes }),
  });
  return null;
}

/** An Entry already linked in this run, by another row: the web moves it, so a plan may not name it twice. */
function groupedEntry(run: RunDocument, ids: readonly number[], groupsOnly: boolean): string | null {
  for (const item of run.conciliated) {
    if (groupsOnly && item.group === undefined) continue;
    const linked = item.group ?? [item.entryId];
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
  // An unlinked candidate is only a hint: it is linked by hand (conciliate with its id), never blocks import.
  if (row.duplicateOf !== null && !selection.includeDuplicates) {
    run.skipped.push({ ...reference(row), reason: 'duplicate' });
    return null;
  }
  return planImport(row, { category: selection.category, today: selection.today }, run);
}

export interface ImportChoice {
  category: Category | null;
  /** Local calendar day. On or before it is Reconciled; after it, Scheduled. */
  today: string;
  /** Replaces the bank value. Only the sign may differ (`checkWrittenValue`). */
  value?: number;
  /** Replaces the suggested description. */
  description?: string;
  /** The other Account: the row is written as a transfer, with a transfer category. */
  transferAccountId?: number;
  /** Replaces the Entry's `observacoes`. */
  notes?: string;
  /** Replaces the suggested tags. */
  tagIds?: number[];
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
  const problem = transferAccountId === null ? categoryProblem(category, value) : transferCategoryProblem(category);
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
  });
  return null;
}

/** An expense or income: the category's tipo must match the sign, and a transfer category needs the other Account. */
function categoryProblem(category: Category, value: number): string | null {
  if (category.tipo === 'd' && value > 0) return t('errorCategoryExpenseNegative', category.nome);
  if (category.tipo === 'r' && value < 0) return t('errorCategoryIncomePositive', category.nome);
  if (category.tipo === 't') return t('errorCategoryIsTransfer', category.nome);
  return null;
}

/** A transfer takes a transfer category, as the web forces one (mdb.js 20842-20844). */
function transferCategoryProblem(category: Category): string | null {
  return category.tipo === 't' ? null : t('errorTransferNeedsTransferCategory', category.nome);
}

export function reference(row: BankTransactionRow): RunReference {
  const integrationId = row.integrationId ?? '';
  return { integrationId, prefix: row.id ?? integrationId };
}

export function label(row: BankTransactionRow): string {
  return row.id ?? row.integrationId ?? '?';
}

export function formatIds(candidates: readonly { id: number }[]): string {
  return candidates.map((candidate) => candidate.id).join(', ');
}
