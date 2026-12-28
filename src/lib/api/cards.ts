import type { CardInvoiceResponse, CardFutureResponse, CloseInvoiceRequest, CloseInvoiceResponse, FirstInvoiceResponse, ReopenInvoiceRequest } from '../../types/index.js';
import { anything, decodeOrFail, date, nullable, number, optional, type Contract } from './contract.js';
import { request } from './request.js';

/** Every invoice of the card, and the due date a purchase is saved with, is counted from this date; without one the caller refuses. */
type FirstInvoiceAnchor = Partial<Pick<FirstInvoiceResponse, 'vencimento'>>;
const FIRST_INVOICE_CONTRACT: Contract<FirstInvoiceAnchor> = { vencimento: optional(date) };

type InvoiceToReopen = Pick<CardInvoiceResponse, 'id' | 'vencimento'>;
type InvoiceToClose = Pick<CardInvoiceResponse, 'id' | 'vencimento' | 'valor' | 'pagamentosAgendados'>;
type InvoiceClosing = Pick<CardInvoiceResponse, 'fechamento'>;
type InvoiceToImport = { fechamento: string | null; lancamentos: unknown };

/** What each write reads from the invoice; the rest of it does not reach the request. */
const REOPEN_CONTRACT: Contract<InvoiceToReopen> = { id: optional(number), vencimento: date };
const CLOSE_CONTRACT: Contract<InvoiceToClose> = { ...REOPEN_CONTRACT, valor: number, pagamentosAgendados: optional(number) };
/** The closing decides the due date a purchase is saved with (JAR-052). */
const CLOSING_CONTRACT: Contract<InvoiceClosing> = { fechamento: date };
/** How far back the Import looks: null is an invoice without a closing, where it stops (#296). It narrows the items itself. */
const IMPORT_CONTRACT: Contract<InvoiceToImport> = { fechamento: nullable(date), lancamentos: anything };

/** The card's first invoice: an object (issue #266), whose vencimento anchors its invoices. null: an empty answer. */
export async function fetchFirstInvoice(cardId: number): Promise<FirstInvoiceAnchor | null> {
  const body = await request<unknown>('GET', `/v1/cartoes/${cardId}/primeiraFatura?id=${cardId}`);
  return body == null ? null : decodeOrFail(FIRST_INVOICE_CONTRACT, body, `GET /v1/cartoes/${cardId}/primeiraFatura`);
}

const invoiceEndpoint = (cardId: number, dueDate: string): string => `/v1/cartoes/${cardId}/fatura/${dueDate}?id=${cardId}&vencimento=${dueDate}`;

/** To show only: nothing checks its format. A command that writes reads the invoice through one of the contracts below. */
export async function fetchInvoiceToShow(cardId: number, dueDate: string): Promise<CardInvoiceResponse> {
  return request<CardInvoiceResponse>('GET', invoiceEndpoint(cardId, dueDate));
}

async function invoiceToWrite<T>(contract: Contract<T>, cardId: number, dueDate: string): Promise<T> {
  const endpoint = invoiceEndpoint(cardId, dueDate);
  return decodeOrFail(contract, await request<unknown>('GET', endpoint), `GET ${endpoint}`);
}

export const fetchInvoiceToClose = (cardId: number, dueDate: string): Promise<InvoiceToClose> => invoiceToWrite(CLOSE_CONTRACT, cardId, dueDate);
export const fetchInvoiceToReopen = (cardId: number, dueDate: string): Promise<InvoiceToReopen> => invoiceToWrite(REOPEN_CONTRACT, cardId, dueDate);

export const fetchInvoiceClosing = async (cardId: number, dueDate: string): Promise<string> =>
  (await invoiceToWrite(CLOSING_CONTRACT, cardId, dueDate)).fechamento.slice(0, 10);
export const fetchInvoiceToImport = (cardId: number, dueDate: string): Promise<InvoiceToImport> => invoiceToWrite(IMPORT_CONTRACT, cardId, dueDate);

export async function fetchCardFuture(cardId: number): Promise<CardFutureResponse> {
  return request<CardFutureResponse>('GET', `/v1/cartoes/${cardId}/parcelasFuturas?id=${cardId}`);
}

/** Closes the card's proximoVencimento invoice, like the web's "Fechar fatura" (POST /cartoes/:id/pagar). */
export async function closeCardInvoice(cardId: number, body: CloseInvoiceRequest): Promise<CloseInvoiceResponse> {
  return request<CloseInvoiceResponse>('POST', `/v1/cartoes/${cardId}/pagar`, body);
}

/** Reopens a closed invoice, like the web's "Reabrir fatura" (POST /cartoes/:id/reabrir). The answer is unused. */
export async function reopenCardInvoice(cardId: number, body: ReopenInvoiceRequest): Promise<unknown> {
  return request<unknown>('POST', `/v1/cartoes/${cardId}/reabrir`, body);
}
