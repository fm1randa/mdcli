import { readFileSync } from 'node:fs';
import { isCalendarDate } from '../../../lib/dates.js';
import { asRecord } from '../../../lib/payload.js';
import { t } from '../../../lib/i18n/index.js';
import { isPositiveSafeInteger } from '../../../utils/parse.js';
import {
  PLAN_ACTION_KEYS,
  SELECTION_ACTIONS,
  checkSearchWindow,
  entryGroup,
  takesKey,
  type EntryGroup,
  type ImportPlanItem,
  type PlanLink,
  type SelectionAction,
} from './document.js';
import { readEntryId } from './selection.js';

/** A `--plan` file: the account it was built for, when the document names one, the selection, its `since` and `search`. */
interface PlanFile {
  accountId: number | null;
  since: string | null;
  /** The conciliation search window `import list --json` writes; a null side keeps the run's default. */
  search: PlanSearch;
  transactions: ImportPlanItem[];
}

interface PlanSearch {
  from: string | null;
  to: string | null;
}

const NO_SEARCH: PlanSearch = { from: null, to: null };

/** A value a plan key holds: absent and null are both "not given" and never reach a reader. */
type Present = NonNullable<unknown>;

/** Reads an optional plan key: null when it is absent or null, otherwise what `read` makes of it. */
function present<T>(input: unknown, read: (input: Present, report: (problem: string) => void) => T, report: (problem: string) => void = () => undefined): T | null {
  return input === undefined || input === null ? null : read(input, report);
}

/**
 * The keys a plan item carries. The selection keys are what the run reads (`notes` and `tags` only a
 * hand-written plan carries); the diagnostic keys come from `import list --json`, so its output is already a valid
 * `--plan` file. Anything else fails.
 */
const SELECTION_KEYS = new Set<string>([
  'id',
  'action',
  ...Object.values(PLAN_ACTION_KEYS).flatMap(({ required, optional }) => [...required, ...optional]),
]);
const DIAGNOSTIC_KEYS = new Set([
  'integrationId',
  'date',
  'bankDescription',
  'suggestedDescription',
  'suggestedTagIds',
  'suggestedCategory',
  'duplicateOf',
  'alreadyConciliated',
  'conciliatedGroup',
  'unreconciledGroups',
  'candidates',
]);
const ITEM_KEYS = new Set([...SELECTION_KEYS, ...DIAGNOSTIC_KEYS]);
/** `import list --json` writes the whole document; a hand-written plan only needs `transactions`. */
const DOCUMENT_KEYS = new Set([
  'account',
  'connection',
  'source',
  'since',
  'statement',
  'search',
  'ai',
  'transactions',
]);

/**
 * Reads a `--plan` file: UTF-8 JSON `{ "transactions": [ ... ] }`, or the whole document
 * `import list --json` writes. An unknown key, an unknown action, or a wrong type fails the whole
 * file, listing every problem, before any request.
 */
export function readPlanFile(path: string): PlanFile {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    throw new Error(t('errorCannotReadPlanFile', path, errorMessage(error)), { cause: error });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(t('errorPlanInvalidJson', errorMessage(error)), { cause: error });
  }
  const plan = asRecord(parsed);
  if (plan === null) throw invalid([t('errorPlanNotObject')]);
  const extra = Object.keys(plan).find((key) => !DOCUMENT_KEYS.has(key));
  if (extra !== undefined) throw invalid([t('errorPlanUnknownKey', quote(extra))]);
  const accountId = readAccount(plan.account);
  const rows = plan.transactions;
  if (!Array.isArray(rows)) throw invalid([t('errorPlanTransactionsMustBeList')]);
  if (rows.length === 0) throw invalid([t('errorPlanEmpty')]);

  const problems: string[] = [];
  const since = present(plan.since, readSince, (problem) => problems.push(problem));
  const search = present(plan.search, readSearch, (problem) => problems.push(problem)) ?? NO_SEARCH;
  const items: ImportPlanItem[] = [];
  rows.forEach((row: unknown, index) => {
    const where = `transactions[${index}]`;
    const item = readItem(row, (problem) => problems.push(`${where}: ${problem}`));
    if (item !== null) items.push(item);
  });
  if (problems.length > 0) throw invalid(problems);
  return { accountId, since, search, transactions: items };
}

/** The `since` from `import list --json`: a calendar day. */
function readSince(input: Present, report: (problem: string) => void): string | null {
  if (typeof input === 'string' && isCalendarDate(input)) return input;
  report(t('errorPlanSince'));
  return null;
}

/** The `search` from `import list --json`: `from` and `to`, each a calendar day or null, `from` not after `to`. */
function readSearch(input: Present, report: (problem: string) => void): PlanSearch {
  const search = asRecord(input);
  const keysOk = search !== null && Object.keys(search).every((key) => key === 'from' || key === 'to');
  const from = keysOk ? present(search.from, searchDay) : undefined;
  const to = keysOk ? present(search.to, searchDay) : undefined;
  if (from === undefined || to === undefined) {
    report(t('errorPlanSearch'));
    return NO_SEARCH;
  }
  const problem = checkSearchWindow({ from, to });
  if (problem !== null) {
    report(problem);
    return NO_SEARCH;
  }
  return { from, to };
}

/** One side of `search`: a calendar day, undefined when it is not one. */
function searchDay(input: Present): string | undefined {
  return typeof input === 'string' && isCalendarDate(input) ? input : undefined;
}

/** The Account the document was built for (`account.id` from `import list --json`); null when absent. */
function readAccount(input: unknown): number | null {
  if (input === undefined) return null;
  const account = asRecord(input);
  if (account === null || !isPositiveSafeInteger(account.id)) throw invalid([t('errorPlanAccount')]);
  return account.id;
}

function readItem(input: unknown, report: (problem: string) => void): ImportPlanItem | null {
  const row = asRecord(input);
  if (row === null) {
    report('must be an object.');
    return null;
  }
  const problems: string[] = [];
  const counted = (problem: string) => {
    problems.push(problem);
    report(problem);
  };
  for (const key of Object.keys(row)) {
    if (!ITEM_KEYS.has(key)) counted(`unknown key ${quote(key)}.`);
  }
  const { id, action } = row;
  if (typeof id !== 'string' || id.trim() === '') counted(t('errorPlanIdMustBeString'));
  if (typeof action !== 'string' || !isAction(action)) {
    counted(t('errorPlanActionOneOf', SELECTION_ACTIONS.join(', ')));
    return null;
  }
  const category = present(row.category, readCategory, counted);
  const value = present(row.value, readValue, counted);
  const description = present(row.description, readDescription, counted);
  const entry = present(row.entry, readEntry, counted);
  const transferAccount = present(row.transferAccount, readTransferAccount, counted);
  const notes = present(row.notes, readNotes, counted);
  const tags = present(row.tags, readTags, counted);
  const entries = present(row.entries, readEntries, counted);
  if (entries !== null && entry !== null) counted(t('errorPlanEntryAndEntries'));
  if (entries !== null && !takesKey(action, 'entries')) counted(t('errorPlanEntriesOnlyConciliate'));
  if (entry !== null && !takesKey(action, 'entry')) counted(t('errorPlanEntryOnlyConciliate'));
  if (category === null && PLAN_ACTION_KEYS[action].required.includes('category')) counted(t('errorPlanCategoryRequired'));
  if (problems.length > 0) return null;
  return {
    id: typeof id === 'string' ? id.trim() : null,
    action,
    category,
    value,
    description,
    transferAccount,
    link: readLink(entry, entries),
    notes,
    tags,
  };
}

/** The link of an item the checks above accepted, so `entry` and `entries` are never both set here. */
function readLink(entry: number | null, entries: EntryGroup | null): PlanLink {
  if (entries !== null) return { kind: 'group', entries };
  return entry === null ? { kind: 'none' } : { kind: 'one', entry };
}

function readCategory(input: Present, report: (problem: string) => void): string | null {
  if (typeof input === 'string' && input.trim() !== '') return input.trim();
  if (isPositiveSafeInteger(input)) return String(input);
  report(t('errorPlanCategory'));
  return null;
}

function readTransferAccount(input: Present, report: (problem: string) => void): string | null {
  if (typeof input === 'string' && input.trim() !== '') return input.trim();
  if (isPositiveSafeInteger(input)) return String(input);
  report(t('errorPlanTransferAccount'));
  return null;
}

function readValue(input: Present, report: (problem: string) => void): number | null {
  if (typeof input === 'number' && Number.isFinite(input)) return input;
  report(t('errorPlanValue'));
  return null;
}

function readDescription(input: Present, report: (problem: string) => void): string | null {
  if (typeof input === 'string') return input;
  report(t('errorPlanDescription'));
  return null;
}

/** Any text, empty included: an empty `notes` clears what the run would send. */
function readNotes(input: Present, report: (problem: string) => void): string | null {
  if (typeof input === 'string') return input;
  report(t('errorPlanNotes'));
  return null;
}

/** A list of tag ids, aliases, or names; an empty list clears the suggested tags. */
function readTags(input: Present, report: (problem: string) => void): string[] | null {
  const tags = Array.isArray(input) ? input.map((tag: unknown) => present(tag, readCategory, () => undefined)) : null;
  if (tags === null || tags.some((tag) => tag === null)) {
    report(t('errorPlanTags'));
    return null;
  }
  return tags.filter((tag) => tag !== null);
}

/** Two or more distinct Entry ids, linked together (the web's `agrupar`). */
function readEntries(input: Present, report: (problem: string) => void): EntryGroup | null {
  const ids = Array.isArray(input) ? input.map((id: unknown) => present(id, readEntry, report)) : null;
  if (ids === null || ids.length < 2 || new Set(ids).size !== ids.length) {
    report(t('errorPlanEntries'));
    return null;
  }
  return ids.some((id) => id === null) ? null : entryGroup(ids.filter((id) => id !== null));
}

function readEntry(input: Present, report: (problem: string) => void): number | null {
  const read = typeof input === 'number' ? readEntryId(input) : null;
  if (read === null) {
    report(t('errorPlanEntry'));
    return null;
  }
  if ('error' in read) {
    report(read.error);
    return null;
  }
  return read.entry;
}

function invalid(problems: readonly string[]): Error {
  return new Error(t('errorInvalidPlanFile', problems.join('\n')));
}

function isAction(value: string): value is SelectionAction {
  return SELECTION_ACTIONS.some((action) => action === value);
}

function quote(key: string): string {
  return JSON.stringify(key);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : t('unknownError');
}
