import { t } from '../../../lib/i18n/index.js';
import type { ExistingEntry, OverwrittenFields } from './candidates.js';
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
  /** The row's `unreconciledGroups`: the import may duplicate what they record. */
  unreconciledGroups?: string[];
}

/** A linked Entry's side. With `sobrescrever` on (`applyOverwrite`), also the fields it replaces. */
type LinkedSide = { value: number; description: string | null } & Partial<OverwrittenFields>;

/**
 * What a conciliated row links to: one Entry, or several at once (the web's `agrupar`), each
 * resolved from the search window so the commit sends it as the web copies it.
 */
export type EntryLink =
  | {
    kind: 'one';
    entryId: number;
    /** Set only with `sobrescrever` on: whether the linked Entry was already reconciled before this run. */
    wasReconciled?: boolean;
  }
  | { kind: 'group'; entries: LinkedGroup };

/** The Entries a group links, never none. */
export type LinkedGroup = readonly [ExistingEntry, ...ExistingEntry[]];

interface ConciliatedItem extends RunReference {
  link: EntryLink;
  before: LinkedSide;
  after: LinkedSide;
  /** Set only when `--plan` or `--edit` writes the notes: the linked item's `observacoes`. */
  notes?: string;
}

/** Where an overwrite toggle came from: a flag or the saved web preference (`readOverwrite` fills what was never saved). */
export type OverwriteSource = 'preferences' | 'flag';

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

/**
 * The overwrite of a run that has not read the preference yet: both toggles off, as the web starts.
 * Only a run with nothing to import keeps it (its `--json` says `default`); `applyOverwrite` replaces it.
 */
const PENDING_OVERWRITE = { value: false, description: false, valueSource: 'default', descriptionSource: 'default' } as const;
type PendingOverwrite = typeof PENDING_OVERWRITE;

/** What `entries import run` would write (dry run) or wrote. `runJson` is its `--json` form. */
export interface RunDocument {
  dryRun: boolean;
  accountId: number;
  connectionAccount: number;
  statement: ImportDocument['statement'];
  overwrite: Overwrite | PendingOverwrite;
  /** The linking mode, rules, AI and notes settings the run followed, each with its source. */
  settings: ImportSettings;
  imported: ImportedItem[];
  conciliated: ConciliatedItem[];
  rejected: RunReference[];
  skipped: (RunReference & { reason: 'duplicate' | 'conciliated' | 'plan' })[];
  markImportedError: string | null;
}

/** A conciliated item as `--json` writes it: the first linked id, and every id when the row links several. */
interface ConciliatedJson extends RunReference {
  entryId: number;
  group?: number[];
  before: LinkedSide;
  after: LinkedSide;
  notes?: string;
  wasReconciled?: boolean;
}

/** A run whose overwrite was read: the only kind the summary prints. */
export type OverwrittenRun = RunDocument & { overwrite: Overwrite };

type RunJson = Omit<RunDocument, 'conciliated'> & { conciliated: ConciliatedJson[] };

/** The `--json` contract of `entries import run`: the run with each link written as `entryId` and `group`. */
export function runJson(run: RunDocument): RunJson {
  return { ...run, conciliated: run.conciliated.map(conciliatedJson) };
}

/** Same keys in the same order as before the link was a union, so the `--json` output stays byte for byte. */
function conciliatedJson(item: ConciliatedItem): ConciliatedJson {
  const { link } = item;
  return {
    integrationId: item.integrationId,
    prefix: item.prefix,
    entryId: link.kind === 'one' ? link.entryId : link.entries[0].candidate.id,
    ...(link.kind === 'group' ? { group: linkedIds(link) } : {}),
    before: item.before,
    after: item.after,
    ...(item.notes === undefined ? {} : { notes: item.notes }),
    ...(link.kind === 'one' && link.wasReconciled !== undefined ? { wasReconciled: link.wasReconciled } : {}),
  };
}

/** Every Entry id the link names, in the order the plan named them. */
export function linkedIds(link: EntryLink): number[] {
  return link.kind === 'one' ? [link.entryId] : link.entries.map((entry) => entry.candidate.id);
}

/** A run with nothing in it yet, its overwrite pending until `applyOverwrite` reads the preference. */
export function emptyRun(document: ImportDocument, dryRun: boolean): RunDocument {
  return {
    dryRun,
    accountId: document.account.id,
    connectionAccount: document.connection.connectionAccount,
    statement: document.statement,
    overwrite: PENDING_OVERWRITE,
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

export function reference(row: BankTransactionRow): RunReference {
  const integrationId = row.integrationId ?? '';
  return { integrationId, prefix: row.id ?? integrationId };
}

export function label(row: BankTransactionRow): string {
  return row.id ?? row.integrationId ?? '?';
}
