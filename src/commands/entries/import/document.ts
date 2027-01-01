import { addInterval, isCalendarDate } from '../../../lib/dates.js';
import { t } from '../../../lib/i18n/index.js';
import type { ImportCandidate } from './candidates.js';
import { asRecord, numberOrNull, textOrNull } from '../../../lib/payload.js';
import { learnedFields } from './suggest.js';

interface ParsedBankTransaction {
  integrationId: string | null;
  date: string | null;
  value: number | null;
  description: string | null;
  categoryId: number | null;
  suggestedDescription: string | null;
  suggestedTagIds: number[];
  transferAccountId: number | null;
}

export interface SuggestedCategory {
  id: number;
  name: string | null;
  /** `transfer`: the default transfer category the web puts on a transfer whose category is not one. */
  source: 'rule' | 'ai' | 'transfer';
}

/** The action a plan takes for one Bank Transaction; the list's default action uses the same names. */
export const SELECTION_ACTIONS = ['import', 'skip', 'reject', 'conciliate'] as const;
export type SelectionAction = (typeof SELECTION_ACTIONS)[number];

/**
 * One Bank Transaction as the `--json` contract carries it from `import list` to a `--plan` file.
 * The list writes the suggestion as the default, so feeding its output straight back plans the run.
 */
export interface ImportSelectionItem {
  /** The prefix (or the whole integrationId) that names the row. */
  id: string | null;
  action: SelectionAction;
  /** Category id, alias, or exact name. Required by `import`; the list writes the suggested id. */
  category: string | null;
  /** The written value: the bank value unless the sign is flipped. */
  value: number | null;
  /** The written description: the suggestion, then the bank text. */
  description: string | null;
  /** The Entry to conciliate with, or null. */
  entry: number | null;
  /**
   * Account id, alias, or exact name: with `import`, the row is written as a transfer between the
   * imported Account and this one. The list writes the transfer rule's account (`contaT`).
   */
  transferAccount: string | null;
}

/**
 * The Entries a plan item names, read from the file's `entry` or `entries`: none (a `conciliate`
 * takes the automatically linked one), one, or two or more linked to the one Bank Transaction as
 * the web's `agrupar`, whose values add up to the bank value. The files refuse both keys at once.
 */
export type PlanLink =
  | { kind: 'none' }
  | { kind: 'one'; entry: number }
  | { kind: 'group'; entries: EntryGroup };

/** The Entries of a group: two or more, as the web's `agrupar` takes them. */
export type EntryGroup = readonly [number, number, ...number[]];

/** `ids` as a group, or null when they are fewer than two. */
export function entryGroup(ids: readonly number[]): EntryGroup | null {
  const [first, second, ...rest] = ids;
  return first === undefined || second === undefined ? null : [first, second, ...rest];
}

/**
 * A selected item as `--plan` and `--edit` write it: the list's contract, with `entry` read as the
 * link, plus the fields only the user writes. The list leaves them out, so its `--json` and the plans
 * made from it stay as they were.
 */
export interface ImportPlanItem extends Omit<ImportSelectionItem, 'entry'> {
  link: PlanLink;
  /** Replaces the Entry's `observacoes` (the web's "Observações"); null keeps what the run would send. */
  notes: string | null;
  /** Tag ids, aliases, or names that replace the suggested tags of an `import`; null keeps the suggestion. */
  tags: string[] | null;
}

/** A key a plan item may carry besides `id` and `action`. */
type PlanKey = Exclude<keyof ImportSelectionItem, 'id' | 'action'> | 'entries' | 'notes' | 'tags';

/**
 * The keys each action uses besides `id` and `action`: the run refuses an `import` without its required
 * key, and `entry`, `entries`, `notes` and `tags` on an action that does not list them. `category`,
 * `value`, `description` and `transferAccount` are on every row `import list --json` writes, so an
 * action that does not list them accepts them. `entries import run --help` prints this table.
 */
export const PLAN_ACTION_KEYS: Record<SelectionAction, { required: readonly PlanKey[]; optional: readonly PlanKey[] }> = {
  import: { required: ['category'], optional: ['value', 'description', 'transferAccount', 'notes', 'tags'] },
  skip: { required: [], optional: [] },
  reject: { required: [], optional: [] },
  conciliate: { required: [], optional: ['entry', 'entries', 'notes'] },
};

/** Whether `action` uses `key`. */
export function takesKey(action: SelectionAction, key: PlanKey): boolean {
  const { required, optional } = PLAN_ACTION_KEYS[action];
  return required.includes(key) || optional.includes(key);
}

/** The transactions contract `import list --json` writes and `import run --plan` reads. */
interface ImportSelectionDocument {
  transactions: ImportSelectionItem[];
}

/** A Bank Transaction in the list: the selection the plan reads, plus what the user needs to choose. */
export interface BankTransactionRow extends ImportSelectionItem {
  integrationId: string | null;
  date: string | null;
  /** The bank text, before the suggestion replaces it. */
  bankDescription: string | null;
  suggestedDescription: string | null;
  suggestedTagIds: number[];
  suggestedCategory: SuggestedCategory | null;
  duplicateOf: number | null;
  /** The linked Entry is already reconciled, or a reconciled group records the row: it is already conciliated. */
  alreadyConciliated: boolean;
  /** The text id of the reconciled group that records the row, only when there is one. Nothing may link it again. */
  conciliatedGroup?: string;
  /**
   * The text ids of the groups that are not reconciled and have the row's date and value, only when there
   * are any and nothing reconciled records the row. A warning: the action and what is written stay the same.
   */
  unreconciledGroups?: string[];
  candidates: ImportCandidate[];
}

export interface ImportDocument extends ImportSelectionDocument {
  account: { id: number; name: string | null };
  connection: { id: number; connectionAccount: number };
  /**
   * `summary`: the new Bank Transactions the connection reports (no --since, when it has any).
   * `statement`: everything since `since`, --since or the web's default start date.
   */
  source: ImportSource;
  since: string | null;
  statement: { start: string | null; end: string | null; balance: number | null };
  search: { from: string | null; to: string | null };
  /** `disabled`: the AI setting (or the rules it needs) is off, so it was not asked. */
  ai: 'ok' | 'unavailable' | 'unused' | 'disabled';
  /** The Bank Transactions. The key is part of the `--json` contract. */
  transactions: BankTransactionRow[];
}

export type ImportSource = 'summary' | 'statement';

export function toImportDocument(input: {
  accountId: number;
  accountName: string | null;
  connectionId: number;
  connectionAccount: number;
  source: ImportSource;
  since: string | null;
  payload: unknown;
  /** The learned rules setting: off, the rows carry no rule category, description, tags or transfer. */
  rules: boolean;
}): ImportDocument {
  const origin = input.source === 'summary'
    ? t('errorStatementOriginSummary')
    : t('errorStatementOriginStatement', input.connectionAccount);
  const record = asRecord(input.payload);
  if (!record) throw new Error(t('errorStatementDidNotReturnStatement', origin));
  const rows = record.lancamentos;
  if (rows !== undefined && !Array.isArray(rows)) throw new Error(t('errorStatementDidNotReturnLancamentos', origin));
  const items = (Array.isArray(rows) ? rows : []).map((row) => readBankTransaction(row, input.rules));
  const prefixes = uniquePrefixes(items.map((item) => item.integrationId));
  const start = textOrNull(record.inicio);
  const end = textOrNull(record.fim);
  return {
    account: { id: input.accountId, name: input.accountName },
    connection: { id: input.connectionId, connectionAccount: input.connectionAccount },
    source: input.source,
    since: input.since,
    statement: { start, end, balance: numberOrNull(record.saldo) },
    search: searchWindow(start, end),
    ai: 'unused',
    transactions: items.map((item, index) => toBankTransactionRow(item, prefixes[index] ?? null)),
  };
}

/** Without the rules, as the web skips `autoClassify` (mdb.js 22516-22521), nothing is learned. */
const NOTHING_LEARNED = { categoryId: null, suggestedDescription: null, suggestedTagIds: [], transferAccountId: null };

function readBankTransaction(value: unknown, rules: boolean): ParsedBankTransaction {
  const record = asRecord(value);
  const learned = rules ? learnedFields(value) : NOTHING_LEARNED;
  return {
    integrationId: textOrNull(record?.integrationId),
    date: textOrNull(record?.data),
    value: numberOrNull(record?.valor),
    description: textOrNull(record?.descricao),
    categoryId: learned.categoryId,
    suggestedDescription: learned.suggestedDescription,
    suggestedTagIds: learned.suggestedTagIds,
    transferAccountId: learned.transferAccountId,
  };
}

function toBankTransactionRow(item: ParsedBankTransaction, id: string | null): BankTransactionRow {
  const suggestedCategory = item.categoryId === null
    ? null
    : { id: item.categoryId, name: null, source: 'rule' as const };
  return {
    id,
    integrationId: item.integrationId,
    date: item.date,
    value: item.value,
    bankDescription: item.description,
    description: item.suggestedDescription ?? item.description,
    suggestedDescription: item.suggestedDescription,
    suggestedTagIds: item.suggestedTagIds,
    suggestedCategory,
    category: suggestedCategory === null ? null : String(suggestedCategory.id),
    duplicateOf: null,
    entry: null,
    transferAccount: item.transferAccountId === null ? null : String(item.transferAccountId),
    alreadyConciliated: false,
    candidates: [],
    action: 'import',
  };
}

/** Why a search window cannot be searched (its start after its end), or null. A one-day window (`from == to`) is valid. */
export function checkSearchWindow({ from, to }: { from: string | null; to: string | null }): string | null {
  return from !== null && to !== null && from > to ? t('errorSearchStartAfterEnd', from, to) : null;
}

/** Statement period expanded by 2 days on each side (the web app's default search). */
function searchWindow(start: string | null, end: string | null): { from: string | null; to: string | null } {
  if (start === null || end === null || !isCalendarDate(start) || !isCalendarDate(end)) {
    return { from: null, to: null };
  }
  return { from: addInterval(start, -2, 'd'), to: addInterval(end, 2, 'd') };
}

/** At least 8 characters, grown until unique in this list. Comparison ignores case. */
function uniquePrefixes(ids: readonly (string | null)[]): (string | null)[] {
  const known: string[] = [];
  for (const id of ids) {
    if (id !== null) known.push(id.toLowerCase());
  }
  return ids.map((id) => {
    if (id === null) return null;
    return id.slice(0, prefixLength(id.toLowerCase(), known));
  });
}

function prefixLength(mine: string, all: readonly string[]): number {
  const start = Math.min(8, mine.length);
  for (let length = start; length < mine.length; length += 1) {
    const head = mine.slice(0, length);
    let count = 0;
    for (const other of all) {
      if (other.startsWith(head)) count += 1;
    }
    if (count === 1) return length;
  }
  return mine.length;
}
