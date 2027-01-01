import { addInterval, calendarDay, compareDates } from '../../../lib/dates.js';
import { asRecord, idOrNull, nonEmptyTextOrNull, numberOrNull, textOrNull } from '../../../lib/payload.js';
import { roundToCents } from '../../../utils/currency.js';
import { autoLinkShifts, type AutoLinkMode } from './preferences.js';

export interface ImportCandidate {
  id: number;
  date: string;
  value: number;
  description: string | null;
  categoryId: number | null;
}

/** What the server replaces on a linked Entry with `sobrescrever` on. */
export interface OverwrittenFields {
  contactId: number | null;
  categoryId: number | null;
  costCenterId: number | null;
  projectId: number | null;
  tagIds: number[];
  documentNumber: string | null;
}

/** An Entry (or invoice item) already in Meu Dinheiro, as the matching reads it. */
export interface ExistingEntry {
  candidate: ImportCandidate;
  /** Status `conciliado`. The web hides it from the candidates and links it only on the same day. */
  reconciled: boolean;
  ndocumento: string | null;
  /** The Bank Transaction the Entry was imported from (the import sends it, commit.ts), when the API returns it. */
  integrationId: string | null;
  /** Read once here, so a linked Entry's before needs no other request. */
  fields: OverwrittenFields;
  /** The Entry as the web sends it in `agrupar` when one Bank Transaction links several (`g()`, mdb.js 21125-21139). */
  grouped: Record<string, unknown>;
}

/**
 * The Entry the server leaves in place of the Entries a Group linked. Its id is text, not an Entry id, so
 * the CLI never offers or links it: a reconciled one tells that its Bank Transaction is recorded (#554),
 * and one that is not reconciled only warns (#557), though the web links it as any other Entry.
 */
export interface GroupEntry {
  groupId: string;
  candidate: { date: string; value: number };
  reconciled: boolean;
  ndocumento: string | null;
  /** The server sends none on a group. */
  integrationId: null;
}

/** The text id of a group: `<number>GL<YYYY-MM-DD>`. */
const GROUP_ID = /^\d+GL\d{4}-\d{2}-\d{2}$/;

/** The Entry fields the web copies into each `agrupar` item, in its order. */
const GROUPED_FIELDS = ['id', 'dataCompetencia', 'valor', 'valorT', 'descricao', 'categoria', 'contato', 'centro', 'projeto', 'contaT', 'tags'];

interface BankSide {
  date: string | null;
  value: number | null;
  ndocumento: string | null;
  integrationId?: string | null;
}

/**
 * The rows that carry an id, a value, and a date, in date order (the web's `z`). A checking account
 * dates an Entry by `dataEfetiva`, then `dataPrevista`; a card dates an invoice item by `dataCompetencia`.
 */
export function readExisting(rows: readonly unknown[], source: 'entry' | 'invoice'): ExistingEntry[] {
  const existing: ExistingEntry[] = [];
  for (const row of rows) {
    const record = asRecord(row);
    if (record === null) continue;
    const id = idOrNull(record.id);
    const value = numberOrNull(record.valor);
    const date = rowDate(record, source);
    if (id === null || value === null || date === null) continue;
    existing.push({
      candidate: { id, date, value, description: textOrNull(record.descricao), categoryId: idOrNull(record.categoria) },
      reconciled: record.status === 'conciliado',
      ndocumento: nonEmptyTextOrNull(record.ndocumento),
      integrationId: nonEmptyTextOrNull(record.integrationId),
      fields: overwrittenFields(record),
      grouped: Object.fromEntries(GROUPED_FIELDS.map((field) => [field, record[field]])),
    });
  }
  // Stable, like Array.prototype.sort in the web: same-day Entries keep the API order.
  return existing.sort((a, b) => compareDates(a.candidate.date, b.candidate.date));
}

/** The groups among the rows `readExisting` leaves out for having no Entry id. */
export function readGroups(rows: readonly unknown[], source: 'entry' | 'invoice'): GroupEntry[] {
  const groups: GroupEntry[] = [];
  for (const row of rows) {
    const record = asRecord(row);
    if (record === null) continue;
    const groupId = groupIdOrNull(record.id);
    const value = numberOrNull(record.valor);
    const date = rowDate(record, source);
    if (groupId === null || value === null || date === null) continue;
    // The value is a sum the server made, so its float rest would miss the bank value.
    const candidate = { date, value: roundToCents(value) };
    groups.push({
      groupId,
      candidate,
      reconciled: record.status === 'conciliado',
      ndocumento: nonEmptyTextOrNull(record.ndocumento),
      integrationId: null,
    });
  }
  return groups;
}

function groupIdOrNull(value: unknown): string | null {
  return typeof value === 'string' && GROUP_ID.test(value) ? value : null;
}

/**
 * Same signed value for checking accounts (the web's `mapaConciliacao` groups
 * by date + value); for credit cards (`card` true) the whole invoice is the
 * candidate list, so value does not filter it out. A document number never
 * drops one: the web only uses it to link the same number first.
 */
export function candidatesFor(bank: BankSide, existing: readonly ExistingEntry[], card?: boolean): ExistingEntry[] {
  return card ? [...existing] : existing.filter((item) => item.candidate.value === bank.value);
}

/**
 * The Entry the web links to each Bank Transaction on its own (mdb.js `rt`), row for row with `banks`,
 * or the reconciled group that already records it.
 * `mode` is the user's setting: `never` links nothing, as the web returns before any match; the others
 * try the day shifts up to their limit (`autoLinkShifts`). For each shift, each Entry not used yet looks up the Bank Transactions on its date plus the shift
 * with its value (first also with its document number, then without) and takes the first one not
 * linked yet. A Reconciled Entry links only with shift 0; on another shift it is used up unlinked.
 * First, unlike the web, an Entry that carries a Bank Transaction's id links to it whatever its
 * date, and leaves the day matching (issue #281): it came from that Bank Transaction.
 * The groups, only the reconciled ones, match next, on the same day only, before the other Entries (the web takes them in API
 * order): an Entry still open must not take a Bank Transaction a group already records (#554).
 */
export function automaticLinks(
  banks: readonly BankSide[],
  existing: readonly ExistingEntry[],
  groups: readonly GroupEntry[],
  mode: AutoLinkMode,
): (ExistingEntry | GroupEntry | null)[] {
  const linked: (ExistingEntry | GroupEntry | null)[] = banks.map(() => null);
  if (mode === 'never') return linked;
  const byBankId = new Map<string, number>();
  banks.forEach((bank, index) => {
    if (bank.integrationId != null && !byBankId.has(bank.integrationId)) byBankId.set(bank.integrationId, index);
  });
  let left = existing.filter((item) => {
    const index = item.integrationId === null ? undefined : byBankId.get(item.integrationId);
    if (index === undefined || linked[index] !== null) return true;
    linked[index] = item;
    return false;
  });

  const withDocument = new Map<string, number[]>();
  const withoutDocument = new Map<string, number[]>();
  banks.forEach((bank, index) => {
    if (linked[index] !== null || bank.date === null || bank.value === null) return;
    const key = `${bank.date}_${bank.value}`;
    push(withoutDocument, key, index);
    if (bank.ndocumento !== null) push(withDocument, `${key}_${bank.ndocumento}`, index);
  });

  /** Links what matches and returns the items still left. */
  const pass = <T extends ExistingEntry | GroupEntry>(items: readonly T[], shift: number, byDocument: boolean): T[] =>
    items.filter((item) => {
      const day = addInterval(item.candidate.date, shift, 'd');
      const key = byDocument ? `${day}_${item.candidate.value}_${item.ndocumento}` : `${day}_${item.candidate.value}`;
      const indexes = (byDocument ? withDocument : withoutDocument).get(key);
      if (indexes === undefined) return true;
      if (item.reconciled && shift !== 0) return false;
      const free = indexes.find((index) => linked[index] === null);
      if (free === undefined) return true;
      linked[free] = item;
      return false;
    });
  pass(pass(groups, 0, true), 0, false);
  for (const shift of autoLinkShifts(mode)) {
    if (left.length === 0) break;
    left = pass(pass(left, shift, true), shift, false);
  }
  return linked;
}

/**
 * The overwritten fields of an Entry or a statement row (same API names). Without `kept`, a missing
 * field is null (tags: empty). With `kept`, a field the row does not have keeps that value: null fields
 * are left out of the request (commit.ts), so the server has nothing to replace them with (inferred).
 */
export function overwrittenFields(record: Record<string, unknown> | null, kept?: OverwrittenFields): OverwrittenFields {
  const take = <T>(value: unknown, read: (value: unknown) => T, old: T): T =>
    value === null || value === undefined ? old : read(value);
  return {
    contactId: take(record?.contato, idOrNull, kept?.contactId ?? null),
    categoryId: take(record?.categoria, idOrNull, kept?.categoryId ?? null),
    costCenterId: take(record?.centro, idOrNull, kept?.costCenterId ?? null),
    projectId: take(record?.projeto, idOrNull, kept?.projectId ?? null),
    tagIds: take(record?.tags, tagIds, kept?.tagIds ?? []),
    documentNumber: take(record?.ndocumento, nonEmptyTextOrNull, kept?.documentNumber ?? null),
  };
}

function tagIds(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.map(idOrNull).filter((id): id is number => id !== null);
}

function push(map: Map<string, number[]>, key: string, index: number): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [index]);
  else list.push(index);
}

/** The day a row matches on: the competence date on an invoice, `entryDate` elsewhere. */
function rowDate(record: Record<string, unknown>, source: 'entry' | 'invoice'): string | null {
  return source === 'invoice' ? calendarDay(record.dataCompetencia) : entryDate(record);
}

/** Effective date when it is a calendar day; otherwise the planned date. `data` is not a fallback. */
function entryDate(record: Record<string, unknown>): string | null {
  const effective = calendarDay(record.dataEfetiva);
  if (effective !== null) return effective;
  return calendarDay(record.dataPrevista);
}
