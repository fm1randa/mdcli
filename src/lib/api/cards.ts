import type { CardInvoiceResponse, CardInvoiceSummary, CardFutureResponse, CloseInvoiceRequest, CloseInvoiceResponse, FirstInvoiceResponse, ReopenInvoiceRequest, WithNulls } from '../../types/index.js';
import type { Decoded } from '../unknown-value.js';
import { anything, decodeOrFail, decodeRecords, decodeToShow, date, either, nullable, number, optional, text, type Contract } from './contract.js';
import { INVOICE_ITEM_COUNTED, INVOICE_ITEM_SHOWN, type ReadInvoiceItem } from './entry-contract.js';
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
  const body = await request('GET', `/v1/cartoes/${cardId}/primeiraFatura?id=${cardId}`);
  return body == null ? null : decodeOrFail(FIRST_INVOICE_CONTRACT, body, `GET /v1/cartoes/${cardId}/primeiraFatura`);
}

const invoiceEndpoint = (cardId: number, dueDate: string) => `/v1/cartoes/${cardId}/fatura/${dueDate}?id=${cardId}&vencimento=${dueDate}` as const;

type InvoiceWithItems = { lancamentos: unknown };
type InvoiceHeader = InvoiceWithItems & { vencimento: string; resumo: unknown };
type InvoiceBill = { id?: number; fechamento?: string | null; valor: number };
type InvoiceSummary = WithNulls<Pick<CardInvoiceSummary,
  | 'vencimento' | 'fechamento' | 'valorFaturaAnterior' | 'pagamentosConf' | 'pagamentosAgen' | 'totalFatura' | 'totalPagar'
  | 'conciliado' | 'nconciliado' | 'receitas' | 'despesas' | 'disponivel'>>;

const ITEMS_CONTRACT: Contract<InvoiceWithItems> = { lancamentos: anything };
const HEADER_CONTRACT: Contract<InvoiceHeader> = { ...ITEMS_CONTRACT, vencimento: date, resumo: anything };
const BILL_CONTRACT: Contract<InvoiceBill> = { id: optional(number), fechamento: optional(nullable(date)), valor: number };
const SUMMARY_CONTRACT: Contract<InvoiceSummary> = {
  vencimento: optional(nullable(date)),
  fechamento: optional(nullable(date)),
  valorFaturaAnterior: optional(nullable(number)),
  pagamentosConf: optional(nullable(number)),
  pagamentosAgen: optional(nullable(number)),
  totalFatura: optional(nullable(number)),
  totalPagar: optional(nullable(number)),
  conciliado: optional(nullable(number)),
  nconciliado: optional(nullable(number)),
  receitas: optional(nullable(number)),
  despesas: optional(nullable(number)),
  disponivel: optional(nullable(number)),
};

/** An invoice as `cards invoice` shows it. */
export interface InvoiceToShow {
  /** The due date of an item without its own. */
  dueDate: string;
  /** null: the API sent no list. */
  items: ReadInvoiceItem[] | null;
  bill: Decoded<InvoiceBill>;
  summary: Decoded<InvoiceSummary>;
}

const readItems = ({ lancamentos }: InvoiceWithItems, context: string): ReadInvoiceItem[] | null =>
  lancamentos == null ? null : decodeRecords(INVOICE_ITEM_COUNTED, INVOICE_ITEM_SHOWN, lancamentos, context);

export async function fetchInvoiceToShow(cardId: number, dueDate: string): Promise<InvoiceToShow> {
  const endpoint = invoiceEndpoint(cardId, dueDate);
  const context = `GET ${endpoint}`;
  const body = await request('GET', endpoint);
  const header = decodeOrFail(HEADER_CONTRACT, body, context);
  return {
    dueDate: header.vencimento,
    items: readItems(header, context),
    bill: decodeToShow(BILL_CONTRACT, body, context),
    summary: decodeToShow(SUMMARY_CONTRACT, header.resumo ?? {}, context, 'resumo.'),
  };
}

/** Only the items of an invoice, for the lists; null when the API sent no list. */
export async function fetchInvoiceItems(cardId: number, dueDate: string): Promise<ReadInvoiceItem[] | null> {
  return readItems(await decodeInvoice(ITEMS_CONTRACT, cardId, dueDate), `GET ${invoiceEndpoint(cardId, dueDate)}`);
}

async function decodeInvoice<T>(contract: Contract<T>, cardId: number, dueDate: string): Promise<T> {
  const endpoint = invoiceEndpoint(cardId, dueDate);
  return decodeOrFail(contract, await request('GET', endpoint), `GET ${endpoint}`);
}

export const fetchInvoiceToClose = (cardId: number, dueDate: string): Promise<InvoiceToClose> => decodeInvoice(CLOSE_CONTRACT, cardId, dueDate);
export const fetchInvoiceToReopen = (cardId: number, dueDate: string): Promise<InvoiceToReopen> => decodeInvoice(REOPEN_CONTRACT, cardId, dueDate);

export const fetchInvoiceClosing = async (cardId: number, dueDate: string): Promise<string> =>
  (await decodeInvoice(CLOSING_CONTRACT, cardId, dueDate)).fechamento.slice(0, 10);
export const fetchInvoiceToImport = (cardId: number, dueDate: string): Promise<InvoiceToImport> => decodeInvoice(IMPORT_CONTRACT, cardId, dueDate);

type Installment = CardFutureResponse[number];
type InstallmentCounted = Pick<Installment, 'id' | 'valor'>;
type InstallmentShown = Pick<Installment, 'descricao' | 'data' | 'parcela' | 'categoria'>;
export type ReadInstallment = InstallmentCounted & Decoded<InstallmentShown>;

const INSTALLMENT_COUNTED: Contract<InstallmentCounted> = { id: either(text, number), valor: number };
const INSTALLMENT_SHOWN: Contract<InstallmentShown> = { descricao: text, data: date, parcela: text, categoria: optional(number) };

/** The card's future installments; an answer of any other shape is no installments. */
export async function fetchCardFuture(cardId: number): Promise<ReadInstallment[]> {
  const body = await request('GET', `/v1/cartoes/${cardId}/parcelasFuturas?id=${cardId}`);
  if (!Array.isArray(body)) return [];
  return decodeRecords(INSTALLMENT_COUNTED, INSTALLMENT_SHOWN, body, `GET /v1/cartoes/${cardId}/parcelasFuturas`);
}

/** Closes the card's proximoVencimento invoice, like the web's "Fechar fatura" (POST /cartoes/:id/pagar). */
export async function closeCardInvoice(cardId: number, body: CloseInvoiceRequest): Promise<CloseInvoiceResponse> {
  return request<CloseInvoiceResponse>('POST', `/v1/cartoes/${cardId}/pagar`, body);
}

/** Reopens a closed invoice, like the web's "Reabrir fatura" (POST /cartoes/:id/reabrir). The answer is unused. */
export async function reopenCardInvoice(cardId: number, body: ReopenInvoiceRequest): Promise<unknown> {
  return request<unknown>('POST', `/v1/cartoes/${cardId}/reabrir`, body);
}
