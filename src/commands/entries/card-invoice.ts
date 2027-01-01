import { fetchFirstInvoice, fetchInvoiceClosing } from '../../lib/api.js';
import { t } from '../../lib/i18n/index.js';
import { addInterval, calendarDay, dueDateInMonth, parseInvoiceMonth, shiftDueDate } from '../../lib/dates.js';
import { parseInteger } from '../../utils/parse.js';
import type { EntryAgenda } from '../../types/index.js';
import { date, decodeToShow, decodeValue, nullable, optional, type Contract } from '../../lib/api/contract.js';
import { ACCOUNTS_CONTEXT } from '../../lib/api/registry.js';
import type { ReadAccount } from '../../lib/api/registry-contract.js';
import { knownOrFail, whenKnown, type Decoded } from '../../lib/unknown-value.js';

export const MAX_INVOICE_STEPS = 24;

const DUE_DATE_CONTRACT: Contract<{ proximoVencimento: string | null | undefined }> = { proximoVencimento: optional(nullable(date)) };

const whereIsCard = (card: ReadAccount): string => `[id=${card.id}].`;

/**
 * The due date (YYYY-MM-DD) the card's invoices are counted from. This file
 * is the only place that reads proximoVencimento (the ESLint rule
 * local/no-due-anchor-fallback bans any read of it elsewhere), through three
 * exports:
 * - cardDueAnchor (creating and listing card entries) takes the API's first
 *   invoice date (GET primeiraFatura) instead, like a new card on the web.
 *   Before this, cards invoice --month assumed day 10, cards invoice and
 *   entries list asked primeiraFatura, and entries create refused
 *   (Maintenance 2026-10-21).
 * - ownDueDate (the Import) has no fallback, and the Import fails.
 * - displayDueDate (cards list) shows the field as the API sends it. Display
 *   only, never an invoice anchor.
 * test/eslint-local-rules.test.ts pins these three as the only readers.
 * primeiraFatura answers an object, like the web reads it
 * (`carregarPrimeiraFatura(id).then(k => k.vencimento)`), not a date string
 * (issue #266).
 */
export async function cardDueAnchor(account: ReadAccount): Promise<string> {
  const own = knownOrFail(account.proximoVencimento);
  if (own !== undefined && own !== null) return decodeValue(date, own, ACCOUNTS_CONTEXT, `${whereIsCard(account)}proximoVencimento`).slice(0, 10);
  const dueDate = calendarDay((await fetchFirstInvoice(account.id))?.vencimento);
  if (!dueDate) throw new Error(t('errorFirstInvoiceNoDueDate', account.id));
  return dueDate;
}

/**
 * The card's own proximoVencimento (YYYY-MM-DD), or null when it has no valid
 * one. No primeiraFatura fallback: the Import starts from the current invoice,
 * like the web (carregarFatura(id, proximoVencimento)), so a card without one
 * fails the Import (decision of 2026-10-23, PR #115). From there it also walks
 * back to the closed invoices the purchases fall in (issue #281).
 */
export function ownDueDate(account: ReadAccount): string | null {
  return calendarDay(knownOrFail(account.proximoVencimento));
}

/** The card's next due date as the API sends it, for cards list. Display only. */
export function displayDueDate(account: ReadAccount): Decoded<{ nextDueDate: string | null; dueDay: number | null }> {
  const nextDueDate = whenKnown(account.proximoVencimento, (own) =>
    whenKnown(decodeToShow(DUE_DATE_CONTRACT, { proximoVencimento: own }, ACCOUNTS_CONTEXT, whereIsCard(account)).proximoVencimento, (day) => day?.slice(0, 10) ?? null));
  return {
    nextDueDate,
    // equivalent-mutant nullish -- the contract checked the date, so its day is always two digits
    dueDay: whenKnown(nextDueDate, (date) => (date ? (parseInteger(date.slice(8, 10)) ?? null) : null)),
  };
}

/**
 * Due date of the invoice a card purchase belongs to. With --invoice the user
 * picks it; otherwise walk from the card's next due date using each invoice's
 * real closing date, since closing days drift by a day or two between months.
 * Every step is an offset from the anchor, so a clamped day (31 -> Feb 28)
 * never carries into later months.
 */
export async function resolveCardDueDate(account: ReadAccount, purchaseDate: string, invoice?: string): Promise<string> {
  if (invoice) parseInvoiceMonth(invoice);

  const anchor = await cardDueAnchor(account);

  if (invoice) {
    return dueDateInMonth(invoice, anchor);
  }

  const closingOf = (offset: number): Promise<string> => fetchInvoiceClosing(account.id, shiftDueDate(anchor, offset));

  let offset = 0;
  for (let step = 0; step < MAX_INVOICE_STEPS; step++) {
    if (purchaseDate > (await closingOf(offset))) {
      offset += 1;
      continue;
    }
    if (purchaseDate <= (await closingOf(offset - 1))) {
      offset -= 1;
      continue;
    }
    return shiftDueDate(anchor, offset);
  }
  throw new Error(t('errorInvoiceNotFound', purchaseDate));
}

/**
 * Due date of the invoice the web app's entry form puts a purchase on when
 * the entry moves to a card (mdb.js, controller sf, tt/Dt): from the card's
 * next due date, step a month at a time (moment's add, so a clamped day
 * stays clamped) while it is before the date; then the first of that due
 * date and the next one whose closing (due date minus `fechamento` days) is
 * after the date. Never an invoice before the next due date. Unlike
 * resolveCardDueDate, no invoice is read. For an installment series that
 * starts past installment 1, the date is moved to that installment first.
 */
export async function formCardDueDate(card: ReadAccount, date: string, agenda?: Omit<EntryAgenda, 'primeiraData'>): Promise<string> {
  const from = agenda && agenda.quantidade > 1 && (agenda.inicial ?? 1) > 1 && isInterval(agenda.intervalo)
    ? addInterval(date, ((agenda.inicial ?? 1) - 1) * agenda.frequencia, agenda.intervalo)
    : date;
  let due = await cardDueAnchor(card);
  while (due < from) due = shiftDueDate(due, 1);
  const closing = addInterval(due, -(knownOrFail(card.fechamento) ?? 0), 'd');
  return from < closing ? due : shiftDueDate(due, 1);
}

// moment's add ignores a unit it does not know, so the date stays put.
function isInterval(value: string): value is 'd' | 'w' | 'M' | 'y' {
  return ['d', 'w', 'M', 'y'].includes(value);
}

