import { parseInteger } from '../utils/parse.js';
import { typeOrExpense } from './entry-type.js';
import type { ReadInstallment } from './api/cards.js';
import type { ReadEntry, ReadInvoiceItem } from './api/entry-contract.js';
import type { ReadAccount, ReadCategory, ReadTag } from './api/registry-contract.js';
import { UNKNOWN, UnknownValue, whenKnown, type Decoded } from './unknown-value.js';
import type { NormalizedCategory, NormalizedAccount, NormalizedCard, NormalizedTag, NormalizedEntry, ListedEntry, EntryRepetition, EntryStatus, NormalizedCardEntry, NormalizedCardInstallment } from '../types/index.js';
function mapCategoryType(tipo: 'd' | 'r' | 't'): 'expense' | 'income' | 'transfer' {
  const typeMap: Record<string, 'expense' | 'income' | 'transfer'> = {
    d: 'expense',
    r: 'income',
    t: 'transfer',
  };
  return typeMap[tipo] ?? 'expense';
}

/** A category of `categories list`. */
export type ListedCategory = Omit<NormalizedCategory, 'system'> & Decoded<Pick<NormalizedCategory, 'system'>>;

export function normalizeCategories({ items }: { items: readonly ReadCategory[] }): ListedCategory[] {
  return items.map((cat) => ({
    id: cat.id,
    name: cat.nome,
    type: mapCategoryType(cat.tipo),
    active: cat.status,
    system: cat.sistema,
    parent: cat.pai || null,
  }));
}

/** Open and enabled: what `--active` lists, the card list keeps, and an account filter searches. */
export function isActiveAccount(account: { status: boolean; encerrada: boolean }): boolean {
  return account.status && !account.encerrada;
}

/** An account whose bank may be unknown. */
export type ListedAccount = Omit<NormalizedAccount, 'bank'> & Decoded<Pick<NormalizedAccount, 'bank'>>;

export function normalizeAccount(acc: Pick<ReadAccount, 'id' | 'nome' | 'tipo' | 'banco' | 'status' | 'encerrada'>): ListedAccount {
  return {
    id: acc.id,
    name: acc.nome,
    type: acc.tipo,
    bank: whenKnown(acc.banco, (bank) => bank?.nome ?? null),
    active: acc.status,
    closed: acc.encerrada,
  };
}

export function normalizeAccounts({ items }: { items: readonly ReadAccount[] }): ListedAccount[] {
  return items.map(normalizeAccount);
}

/**
 * An account plus the card settings the web app's card form edits (md.js):
 * limite, fechamento (closing, in days before the due date), contada (the
 * account that pays the invoice). No balance: for a card it is the Open
 * Finance statement figure (saldoUltimoExtrato), not what is owed.
 */
export function normalizeCard(card: ReadAccount): ListedAccount & Decoded<Omit<NormalizedCard, keyof NormalizedAccount | 'dueDay' | 'nextDueDate'>> {
  return {
    ...normalizeAccount(card),
    limit: card.limite ?? null,
    nextClosingDate: whenKnown(card.proximoFechamento, dayOrNull),
    closingDaysBeforeDue: card.fechamento ?? null,
    paymentAccountId: card.contada ?? null,
  };
}

export function normalizeTags(tags: readonly ReadTag[]): (Omit<NormalizedTag, 'color'> & Decoded<Pick<NormalizedTag, 'color'>>)[] {
  return tags.map((tag) => ({
    id: tag.id,
    name: tag.nome,
    color: whenKnown(tag.cor, (cor) => `#${cor}`),
    active: tag.status,
  }));
}

/**
 * The API labels an entry conciliado, confirmado (confirmed, not reconciled -
 * what `--confirmed` creates), pendente (not confirmed, planned date today or
 * earlier - what `-p` creates) or agendado (not confirmed, future date; `-p`
 * with a future date). These are the four states `-s` filters on. Card
 * purchases only have conciliado / nconciliado (unreconciled), which the web
 * app reports as Confirmado.
 */
export const ENTRY_STATUS_LABELS: Record<string, EntryStatus> = {
  conciliado: 'reconciled',
  confirmado: 'confirmed',
  nconciliado: 'confirmed',
  pendente: 'pending',
  agendado: 'scheduled',
};

/**
 * A label outside the table is 'unknown', not a guess: the old 'pending'
 * fallback hid 'confirmado' until #71 (Maintenance 2026-10-19). The raw label
 * is in entries show --raw.
 */
function mapEntryStatus(status: string | undefined): EntryStatus {
  const known = status !== undefined && Object.hasOwn(ENTRY_STATUS_LABELS, status) ? ENTRY_STATUS_LABELS[status] : undefined;
  return known ?? 'unknown';
}

function mapEntryType({ projecaoFatura, tipo }: Decoded<ListedEntry>): Decoded<NormalizedEntry>['type'] {
  if (projecaoFatura instanceof UnknownValue || tipo instanceof UnknownValue) return UNKNOWN;
  // Invoice projections (faturas: true) have no tipo; treating them as expense
  // double-counts when the card is also in the filter. Flag them explicitly.
  if (projecaoFatura != null) return 'invoice';
  // Card invoice payment (moves money from the checking account to the card).
  // Not income/expense: it has contaT/transferencia like a transfer.
  if (tipo === 'p') return 'payment';
  return mapCategoryType(typeOrExpense(tipo));
}

/** The web app's Repetição: no parcela = única, "fixa" = fixa, "2/6" = parcelada. */
function mapRepetition(parcela: string | null | undefined): EntryRepetition {
  if (!parcela) return 'single';
  return parcela === 'fixa' ? 'fixed' : 'installment';
}

/**
 * The web app (md.js) loads an outgoing half with metaEconomiaOrigem and an
 * incoming one with metaEconomiaDestino, each falling back to metaEconomia,
 * the field of an expense or income; 0 means no goal. The other side's field
 * comes last: the GET of a withdrawal's destination half may carry only
 * metaEconomiaOrigem.
 */
function savingsGoalOf({ valor, metaEconomia, metaEconomiaOrigem, metaEconomiaDestino }: Decoded<ListedEntry>): number | null | UnknownValue {
  // Without the value the side is unknown; an unknown goal field is truthy and is answered in its turn.
  if (valor instanceof UnknownValue) return UNKNOWN;
  const outgoing = valor < 0;
  const own = outgoing ? metaEconomiaOrigem : metaEconomiaDestino;
  const other = outgoing ? metaEconomiaDestino : metaEconomiaOrigem;
  return own || metaEconomia || other || null;
}

const dayOrNull = (date: string | null | undefined): string | null => date?.slice(0, 10) ?? null;

type ShownFields = 'status' | 'seriesId' | 'effectiveDate' | 'transferAccountId' | 'savingsGoalId' | 'documentNumber';
/** An entry of a list: a field the list only shows may be unknown; the ones it filters, groups or adds up by are known. */
export type ListedRow = Omit<NormalizedEntry, ShownFields> & Decoded<Pick<NormalizedEntry, ShownFields>>;

/** A field the API sent in an unexpected format stays unknown. */
export function normalizeEntry(entry: ReadEntry): ListedRow;
export function normalizeEntry(entry: Decoded<ListedEntry>): Decoded<NormalizedEntry>;
export function normalizeEntry(entry: Decoded<ListedEntry>): Decoded<NormalizedEntry> {
  return {
    id: entry.id != null && entry.id !== '' ? entry.id : `invoice:${String(entry.projecaoFatura)}`,
    description: entry.descricao,
    // The planned date is what the list's date range filters on (and what
    // the web app shows); data can differ, e.g. on card purchases.
    date: whenKnown(entry.dataPrevista ?? entry.data, (date) => date.slice(0, 10)),
    value: entry.valor,
    type: mapEntryType(entry),
    status: whenKnown(entry.status, mapEntryStatus),
    accountId: entry.conta,
    categoryId: entry.categoria ?? null,
    installment: entry.parcela ?? null,
    repetition: whenKnown(entry.parcela, mapRepetition),
    seriesId: entry.agendaId ?? null,
    effectiveDate: whenKnown(entry.dataEfetiva, dayOrNull),
    competenceDate: whenKnown(entry.dataCompetencia, dayOrNull),
    transferAccountId: entry.contaT ?? null,
    savingsGoalId: savingsGoalOf(entry),
    tagIds: entry.tags ?? [],
    notes: entry.observacoes ?? '',
    documentNumber: whenKnown(entry.ndocumento, (text) => text || null),
  };
}

export function normalizeEntries(entries: readonly ReadEntry[]): ListedRow[] {
  return entries.map((entry) => normalizeEntry(entry));
}

/**
 * date is the invoice due date (dataPrevista ?? vencimento), the same rule as
 * entries list, so one item has one date in both commands (real use
 * 2026-10-19). dueDate (deprecated) repeats it for compatibility; purchaseDate is the
 * item's data (e.g. 2025-11-19 for an installment 12/18).
 */
export function normalizeCardEntries(items: readonly ReadInvoiceItem[], vencimento: string): NormalizedCardEntry[] {
  return items.map((entry) => {
    const dueDate = (entry.dataPrevista ?? vencimento).slice(0, 10);
    return {
      id: entry.id,
      description: entry.descricao,
      date: dueDate,
      dueDate,
      purchaseDate: entry.data.slice(0, 10),
      competenceDate: (entry.dataCompetencia ?? entry.data).slice(0, 10),
      value: entry.valor,
      categoryId: entry.categoria ?? null,
      installment: entry.parcela ?? null,
    };
  });
}

/** Remaining installments including the current one: "13/18" → 6. */
function remainingFromInstallment(parcela: string | undefined): number {
  const [, currentText, totalText] = parcela?.match(/^(\d+)\/(\d+)$/) ?? [];
  if (currentText === undefined || totalText === undefined) return 0;
  const current = parseInteger(currentText);
  const total = parseInteger(totalText);
  if (current === undefined || total === undefined) return 0;
  return total - current + 1;
}

/** Remaining comes from "N/M": the API sends no count of its own. */
export function normalizeCardInstallments(installments: readonly ReadInstallment[]): (Decoded<NormalizedCardInstallment> & Pick<NormalizedCardInstallment, 'value'>)[] {
  return installments.map((item) => ({
    id: item.id,
    description: item.descricao,
    date: item.data,
    value: item.valor,
    installment: item.parcela,
    remaining: whenKnown(item.parcela, remainingFromInstallment),
    categoryId: item.categoria ?? null,
  }));
}
