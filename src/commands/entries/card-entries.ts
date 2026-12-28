import { fetchAllEntries, fetchInvoiceToShow, isCreditCard, loadSessionPreferences } from '../../lib/api.js';
import { t } from '../../lib/i18n/index.js';
import { shiftDueDate } from '../../lib/dates.js';
import type { Account, CardInvoiceEntry, CardInvoiceResponse, Entry, ListedEntry } from '../../types/index.js';
import { asEntryId } from '../../lib/entry-id-brands.js';
import type { CreatedEntryLookup } from './entry-id.js';
import { cardDueAnchor } from './card-invoice.js';
import { statusBit, typeBit, type ListParams } from './filters.js';
import { typeForSign } from './type.js';
import { toCents } from '../../utils/currency.js';
import { mapConcurrent } from '../../utils/concurrency.js';

// Invoice requests in flight at once for entries list/summary: enough to cut
// the wait, few enough not to hammer the API.
const INVOICE_CONCURRENCY = 4;

/** `strict` is an explicit account selection: one failed invoice fails the command.
 * `continue` is the default active set: a failed invoice is reported and the rest is kept. */
type InvoiceFailurePolicy = 'strict' | 'continue';

export interface FailedInvoice {
  cardId: number;
  cardName: string;
  dueDate: string;
  message: string;
}

type InvoiceRead =
  | { ok: true; invoice: CardInvoiceResponse }
  | { ok: false; failure: FailedInvoice };


/** Due dates of the card's invoices that fall within [from, to]. */
async function dueDatesInRange(card: Account, from: string, to: string): Promise<string[]> {
  const anchor = await cardDueAnchor(card);
  // shiftDueDate clamps the anchor's day in every month (31 -> Feb 28).
  const base = `${from.slice(0, 7)}-${anchor.slice(8, 10)}`;
  const dates: string[] = [];
  for (let offset = 0; ; offset++) {
    const due = shiftDueDate(base, offset);
    if (due.slice(0, 7) > to.slice(0, 7)) return dates;
    if (due >= from && due <= to) dates.push(due);
  }
}

/** An invoice item in the statement list's shape, filling what the invoice may leave out. */
function toEntry(item: CardInvoiceEntry, card: Account, dueDate: string): Entry {
  // eslint-disable-next-line local/no-type-assertion -- an invoice item fills the statement fields it lacks here; the invoice and statement types do not share a declared base.
  return {
    ...item,
    conta: item.conta ?? card.id,
    tipo: item.tipo ?? typeForSign(item.valor),
    // A card purchase is confirmed and unreconciled until its invoice is paid.
    status: item.status ?? 'confirmado',
    dataPrevista: item.dataPrevista ?? dueDate,
    dataCompetencia: item.dataCompetencia ?? item.data,
  } as Entry;
}

async function readInvoice(card: Account, dueDate: string, policy: InvoiceFailurePolicy): Promise<InvoiceRead> {
  try {
    return { ok: true, invoice: await fetchInvoiceToShow(card.id, dueDate) };
  } catch (error) {
    if (policy === 'strict') throw error;
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, failure: { cardId: card.id, cardName: card.nome, dueDate, message } };
  }
}

function inMask(mask: number | undefined, bit: number): boolean {
  return mask === undefined || (mask & bit) !== 0;
}

function matchesFilters(entry: ListedEntry, params: ListParams): boolean {
  // The same bits the API filters the statement on (filters.ts), used
  // both for statement items and for invoice projections that stay.
  const status = statusBit(entry.status);
  if (status && !inMask(params.status, status)) return false;
  // tipoLancamento 0 lists every type on the API (docs/api-filters.md).
  if (params.entryType !== undefined && params.entryType !== 0 && !inMask(params.entryType, typeBit(entry))) return false;
  const repetitionBit = !entry.parcela ? 1 : entry.parcela === 'fixa' ? 4 : 2;
  if (!inMask(params.repetition, repetitionBit)) return false;
  if (params.categoryIds?.length && !params.categoryIds.includes(entry.categoria ?? -1)) return false;
  if (params.tagIds?.length && !(entry.tags ?? []).some((t) => params.tagIds?.includes(t))) return false;
  if (params.value !== undefined && toCents(entry.valor) !== toCents(params.value)) return false;
  if (params.keywords) {
    const text = `${entry.descricao} ${entry.observacoes ?? ''}`.toLowerCase();
    if (!text.includes(params.keywords.toLowerCase())) return false;
  }
  return true;
}

/**
 * Entries for `entries list`/`summary`. The statement list (finalidade 1,
 * the web app's Extrato) leaves out card purchases, and the web app never
 * reads them from it: its card screens (Fatura, card reconciliation) load
 * each invoice. So for every card among the accounts, the purchases of the
 * invoices due within the range are added, filtered like the API would,
 * skipping any the statement list already returned. `continue` keeps a failed
 * invoice as data. `strict` throws, so an explicit account selection still stops.
 * `accounts` is every account of the user, read once by the filters: it also
 * seeds the session preferences, which would otherwise read them again.
 */
export async function fetchListEntries(
  params: ListParams,
  accounts: Account[],
  policy: InvoiceFailurePolicy,
): Promise<{ entries: ListedEntry[]; failedInvoices: FailedInvoice[] }> {
  await loadSessionPreferences(Promise.resolve(accounts));
  const listed = await fetchAllEntries(params);
  const cards = accounts.filter((a) => params.accountIds.includes(a.id) && isCreditCard(a));
  // When the card is also in -a, its purchases come from the invoices below.
  // Drop the statement's projecaoFatura for that card so the bill is not
  // counted twice (real use 2026-10-19 / regression of #78 over #72).
  const cardIds = new Set(cards.map((c) => c.id));
  const withoutDupedInvoices = listed.filter((e) => {
    if (e.projecaoFatura == null) return true;
    if (cardIds.has(e.projecaoFatura)) return false;
    return matchesFilters(e, params);
  });
  // A year on two cards is 24 invoices: fetch them a few at a time instead of
  // one after the other (Maintenance 2026-10-21). Results come back in card
  // and due-date order, so the dedupe below keeps the same entry as before.
  const wanted = await mapConcurrent(cards, INVOICE_CONCURRENCY, async (card) =>
    (await dueDatesInRange(card, params.startDate, params.endDate)).map((due) => ({ card, due }))
  );
  const reads = await mapConcurrent(wanted.flat(), INVOICE_CONCURRENCY, async ({ card, due }) => ({
    card,
    due,
    read: await readInvoice(card, due, policy),
  }));
  const seen = new Set(withoutDupedInvoices.map((e) => String(e.id)));
  const fromInvoices: Entry[] = [];
  const failedInvoices: FailedInvoice[] = [];
  for (const { card, due, read } of reads) {
    if (!read.ok) {
      failedInvoices.push(read.failure);
      continue;
    }
    for (const item of read.invoice.lancamentos ?? []) {
      const entry = toEntry(item, card, due);
      if (seen.has(String(entry.id)) || !matchesFilters(entry, params)) continue;
      seen.add(String(entry.id));
      fromInvoices.push(entry);
    }
  }
  if (fromInvoices.length === 0) return { entries: withoutDupedInvoices, failedInvoices };
  const date = (e: ListedEntry): string => (e.dataPrevista ?? e.data).slice(0, 10);
  const entries = [...withoutDupedInvoices, ...fromInvoices].sort((a, b) => date(a).localeCompare(date(b)));
  return { entries, failedInvoices };
}

/**
 * Where the entry ID of a card purchase shows up: POST answers an occurrence
 * ID (see entry-id.ts) and the entry ID is only in the invoice. The purchase
 * is found there by description and value; an older identical one gives a
 * lower ID, so the resolver keeps the newest (highest).
 */
export function cardEntryLookup(card: {
  id: number;
  dueDate: string;
  description: string;
  value: number;
}): CreatedEntryLookup {
  return {
    looksUpAnyId: true,
    find: async () => {
      const invoice = await fetchInvoiceToShow(card.id, card.dueDate);
      return (invoice.lancamentos ?? [])
        .filter((e) => e.descricao === card.description && toCents(e.valor) === toCents(card.value))
        .flatMap((e) => {
          const id = asEntryId(e.id);
          return id === undefined ? [] : [id];
        });
    },
    notFound: (id) =>
      t(
        'warningCardEntryIdNotFound',
        id,
        card.dueDate,
        card.id,
        card.dueDate.slice(0, 7)
      ),
  };
}
