// GET /v1/cartoes/:id/... for scripts/mock-api.ts: invoice, future installments
// and the first invoice date.
import type { CardFutureResponse, CardInvoiceEntry, CardInvoiceResponse, Entry, FirstInvoiceResponse } from '../src/types/index.js';
import { cardInvoice, firstInvoice } from '../test/fixtures.js';
import { roundToCents } from '../src/utils/currency.js';
import { parseId } from '../src/utils/parse.js';
import { invoiceItems } from './mock-card-purchases.js';
import { paymentCardInvoice } from './mock-invoice-payment.js';
import { json, notFound } from './mock-http.js';

const sum = (items: ReadonlyArray<{ valor: number }>): number => roundToCents(items.reduce((total, e) => total + e.valor, 0));

/** Closing date ~8 days before due, matching the unit-test fixtures. */
function closingFor(dueDate: string): string {
  const closing = new Date(`${dueDate}T12:00:00`);
  closing.setDate(closing.getDate() - 8);
  const yy = closing.getFullYear();
  const mm = String(closing.getMonth() + 1).padStart(2, '0');
  const dd = String(closing.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/** An invoice item with the fields the real API sends on every one (real use 2026-12-28); the seeds keep only what tells them apart. */
function invoiceItem(item: CardInvoiceEntry, cardId: number, due: string, invoiceId: number | undefined): CardInvoiceEntry {
  const paid = item.status === 'conciliado';
  return {
    conta: cardId,
    dataPrevista: due,
    dataCompetencia: item.data,
    dataEfetiva: paid ? due : null,
    valorPrevisto: item.valor,
    valorEfetivo: paid ? item.valor : null,
    plastico: null,
    tags: [],
    ...(invoiceId === undefined ? {} : { fatura: invoiceId }),
    ...item,
  };
}

/**
 * valor and resumo of a mock invoice, with the resumo field names the web app
 * reads (md.js, resumo.setParams). Bill total excludes payments (tipo p),
 * matching resumo.totalFatura on the real API (real use 2026-10-19); the
 * payments listed in an invoice paid the previous one.
 */
function invoiceTotals(
  lancamentos: readonly CardInvoiceEntry[],
  conta: number,
  vencimento: string,
  fechamento: string,
  limite: number | undefined
) {
  const purchases = lancamentos.filter((e) => e.tipo !== 'p');
  const payments = lancamentos.filter((e) => e.tipo === 'p');
  const totalFatura = sum(purchases);
  const disponivel = limite === undefined ? undefined : roundToCents(limite + totalFatura);
  // The real API sends these both at the top of the invoice and in resumo.
  const shared = {
    conciliado: sum(purchases.filter((e) => e.status === 'conciliado')),
    nconciliado: sum(purchases.filter((e) => e.status !== 'conciliado')),
    totalFixo: 0,
  };
  return {
    ...shared,
    ...(disponivel === undefined ? {} : { disponivel }),
    valor: totalFatura,
    conta,
    pagamentos: sum(payments),
    pagamentosAgendados: 0,
    resumo: {
      ...shared,
      vencimento,
      fechamento,
      // null on part of the real invoices (#522): here a card without a limit, and an invoice that paid no previous one.
      disponivel: disponivel ?? null,
      valorFaturaAnterior: payments.length === 0 ? null : -sum(payments),
      pagamentosConf: sum(payments.filter((e) => e.status === 'conciliado')),
      pagamentosAgen: sum(payments.filter((e) => e.status !== 'conciliado')),
      totalFatura,
      totalFaturaAtual: totalFatura,
      totalPagar: totalFatura,
      transferencias: 0,
      receitas: sum(purchases.filter((e) => e.valor > 0)),
      despesas: sum(purchases.filter((e) => e.valor < 0)),
    },
  };
}

/** The invoice of `cardId` due on `due`, with every field the real API sends. */
function invoiceOf(cardId: number, due: string, limite?: number): CardInvoiceResponse & { lancamentos: CardInvoiceEntry[] } {
  const payment = paymentCardInvoice(cardId, due);
  const lancamentos = (payment?.lancamentos ?? invoiceItems(cardId, due)).map((item) => invoiceItem(item, cardId, due, payment?.id));
  const closing = payment?.fechamento ?? closingFor(due);
  return {
    ...cardInvoice(due, closing),
    ...invoiceTotals(lancamentos, cardId, due, closing, limite),
    ...payment,
    lancamentos,
  };
}

/** The invoices with seeded items: [card, due date]. 202 is the first card to list the items every plain card shares. */
const SEEDED_INVOICES = [[202, '2026-01-16'], [202, '2026-11-16'], [206, '2026-02-16'], [206, '2026-03-16'], [207, '2026-03-16']] as const;

/** The seeded invoice item with `id` as GET /v1/lancamentos/:id answers it, which leaves null fields out. */
export function invoiceEntry(id: number): Entry | undefined {
  for (const [cardId, due] of SEEDED_INVOICES) {
    const item = invoiceOf(cardId, due).lancamentos.find((candidate) => candidate.id === id);
    if (!item) continue;
    const { dataEfetiva, valorEfetivo, plastico, status, ...entry } = item;
    return {
      ...entry,
      conta: cardId,
      dataPrevista: due,
      status: status === 'conciliado' ? 'conciliado' : 'nconciliado',
      ...(dataEfetiva != null && { dataEfetiva }),
      ...(valorEfetivo != null && { valorEfetivo }),
      ...(plastico != null && { plastico }),
    };
  }
  return undefined;
}

/** Every seeded purchase, dated by the due date of its invoice. */
export function seededPurchases(): Entry[] {
  return SEEDED_INVOICES.flatMap(([cardId, due]) => invoiceOf(cardId, due).lancamentos).flatMap(({ id, tipo }) => {
    const purchase = tipo === 'p' || typeof id !== 'number' ? undefined : invoiceEntry(id);
    return purchase ? [purchase] : [];
  });
}

/** The card requests of a mock server, or null for any other request. */
export function cardsRoute(
  req: Request,
  path: string,
  isCreditCard: (id: unknown) => boolean,
  limitOf: (id: number) => number | undefined
): Response | null {
  if (req.method !== 'GET') return null;

  const [, firstCard] = path.match(/^\/api\/v1\/cartoes\/(\d+)\/primeiraFatura$/) ?? [];
  if (firstCard !== undefined) {
    const id = parseId(firstCard);
    if (id === undefined || !isCreditCard(id)) return notFound();
    // An object, like the real API (issue #266), not a date string.
    const body: FirstInvoiceResponse = firstInvoice(id, '2026-01-16', closingFor('2026-01-16'));
    return json<`GET /v1/cartoes/${number}/primeiraFatura`>(body);
  }

  const [, invoiceCard, due] = path.match(/^\/api\/v1\/cartoes\/(\d+)\/fatura\/(\d{4}-\d{2}-\d{2})$/) ?? [];
  if (invoiceCard !== undefined && due !== undefined) {
    const id = parseId(invoiceCard);
    if (id === undefined || !isCreditCard(id)) return notFound();
    return json<`GET /v1/cartoes/${number}/fatura/${string}`>(invoiceOf(id, due, limitOf(id)));
  }

  const [, futureCard] = path.match(/^\/api\/v1\/cartoes\/(\d+)\/parcelasFuturas$/) ?? [];
  if (futureCard !== undefined) {
    const id = parseId(futureCard);
    if (id === undefined || !isCreditCard(id)) return notFound();
    // Real API: bare array, same item shape as an invoice.
    const installments: CardFutureResponse = [
      {
        id: 801,
        descricao: 'Notebook',
        valor: -250,
        valorPrevisto: -250,
        data: '2026-02-16',
        dataCompetencia: '2026-02-16',
        dataPrevista: '2026-02-16',
        conta: id,
        plastico: null,
        parcela: '3/6',
        agenda: { frequencia: 1, intervalo: 'M', quantidade: 6, primeiraData: '2025-12-16' },
        categoria: 10,
        tipo: 'd',
        status: 'nconciliado',
      },
    ];
    return json<`GET /v1/cartoes/${number}/parcelasFuturas`>(installments);
  }

  return null;
}
