import type { EntryAgenda, EntryCore } from './entry.js';

// Credit Card Types
/** An entry of an invoice. Only the required fields of the core are known for
 * sure; the others are read when present (the web app's card reconciliation
 * sorts them by dataCompetencia). `data` is the purchase date, and `fatura`
 * comes only on a closed invoice. dataEfetiva, valorPrevisto, valorEfetivo and
 * agenda were seen in real use (2026-12-28), and the CLI reads none of them. */
export interface CardInvoiceEntry extends EntryCore {
  parcela?: string;
  dataCompetencia?: string;
  agendaId?: number;
  /** The Bank Transaction an imported item came from: the import sends it (commit.ts). Not read by the web. */
  integrationId?: string;
}

/**
 * The invoice summary the web app shows next to the items. Field names are the
 * ones the card screen copies from `fatura.resumo` (md.js, `resumo.setParams`);
 * the web takes the limit from the card (`cartao.limite`), not from here.
 * Amounts follow the API's signs (an expense bill is negative). Any field may be
 * missing, so the CLI shows only what comes back.
 */
export interface CardInvoiceSummary {
  vencimento?: string;
  fechamento?: string;
  /** Previous invoice's bill; null on part of the invoices (#522). */
  valorFaturaAnterior?: number | null;
  /** Confirmed payments of the invoice. */
  pagamentosConf?: number;
  /** Scheduled (not yet confirmed) payments. */
  pagamentosAgen?: number;
  totalFatura?: number;
  totalPagar?: number;
  totalFaturaAtual?: number;
  totalFixo?: number;
  /** Reconciled and unreconciled parts of the bill. */
  conciliado?: number;
  nconciliado?: number;
  receitas?: number;
  despesas?: number;
  transferencias?: number;
  /** Available credit limit; null on part of the invoices (#522). */
  disponivel?: number | null;
  /** Seen in a real use probe (2026-10-19); not read by the web app. */
  pagamentos?: number;
}

export interface CardInvoiceResponse {
  /** Not guaranteed: every reader decides what an invoice without the list means. */
  lancamentos?: CardInvoiceEntry[] | null;
  vencimento: string;
  fechamento: string;
  /** Bill total (same as resumo.totalFatura); not the sum of lancamentos when
   * a payment (tipo p) is listed among them. */
  valor: number;
  resumo?: CardInvoiceSummary;
  /** Present when the invoice is closed. */
  id?: number;
  /** Payments already scheduled for the invoice (positive); the web's close dialog adds it to valor (mdb.js, PagarFaturaController). */
  pagamentosAgendados?: number;
  /** Seen in real use (2026-12-28), like the fields below; the CLI reads them from resumo. */
  conta?: number;
  pagamentos?: number;
  conciliado?: number;
  nconciliado?: number;
  totalFixo?: number;
  disponivel?: number;
}

/**
 * POST /v1/cartoes/:id/pagar: the web's "Fechar fatura" (mdb.js, cartoesService.fecharFatura and
 * PagarFaturaController.ok). It closes the card's proximoVencimento invoice and, when valor is not 0,
 * schedules its payment from contaT.
 */
export interface CloseInvoiceRequest {
  conta: number;
  /** Payment date (YYYY-MM-DD). */
  data: string;
  /** Amount to schedule, the invoice's sign (an expense bill is negative); 0 schedules nothing. */
  valor: number;
  /** Paying account, as the web sends it: the id as a string. */
  contaT: string;
  confirmado: boolean;
  automatico: boolean;
  /** The invoice's due date. The web sends the card's proximoVencimento; the CLI sends the same date as GET fatura returns it, since only card-invoice.ts may read proximoVencimento (local/no-due-anchor-fallback). */
  vencimento: string;
  anexos: number[];
  lembrete: number;
}

/** What the web reads from the close answer (conta, vencimento); the rest of the body is unknown. */
export interface CloseInvoiceResponse {
  conta: number;
  vencimento: string;
}

/** POST /v1/cartoes/:id/reabrir: the web's "Reabrir fatura" (mdb.js, cartoesService.reabrirFatura). */
export interface ReopenInvoiceRequest {
  vencimento: string;
}

/**
 * GET /v1/cartoes/:id/primeiraFatura: the card's first invoice as an object
 * (real use 2026-11-09), not a date string. The web app reads only
 * `vencimento` (md.js, `carregarPrimeiraFatura(...).then(k => k.vencimento)`)
 * and `valor` (the previous bill on the account form); the other fields were
 * seen in that real response and are typed loosely, since nothing reads them.
 */
export interface FirstInvoiceResponse {
  /** Due date of the first invoice (YYYY-MM-DD, possibly with a time). */
  vencimento: string;
  fechamento?: string;
  valor?: number;
  conta?: number;
  pagamentos?: number;
  pagamentosAgendados?: number;
  conciliado?: number;
  nconciliado?: number;
  id?: number | null;
}

/** One future installment. The real API returns these as a bare array from
 * GET /v1/cartoes/:id/parcelasFuturas (same shape as invoice items), with no
 * count of the remaining ones. */
interface CardFutureInstallment {
  id: number | string;
  descricao: string;
  valor: number;
  data: string;
  parcela: string;
  /** Seen in real use (2026-12-28), like valorPrevisto, conta, plastico and agenda; the CLI reads none of them. */
  dataCompetencia?: string;
  dataPrevista?: string;
  valorPrevisto?: number;
  conta?: number;
  plastico?: number | null;
  agenda?: EntryAgenda;
  categoria?: number;
  agendaId?: number;
  status?: string;
  tipo?: 'd' | 'r' | 't' | 'p';
}

/** The real API: a bare array. */
export type CardFutureResponse = CardFutureInstallment[];

export interface NormalizedCardEntry {
  id: number | string;
  description: string;
  /** Invoice due date, the same date entries list --json shows for this item. */
  date: string;
  /** @deprecated Same as date; kept in the JSON so scripts written against #83 keep working. */
  dueDate: string;
  /** The item's data: when the purchase was made (e.g. a year earlier for 12/18). */
  purchaseDate: string;
  competenceDate: string;
  value: number;
  categoryId: number | null;
  installment: string | null;
}

export interface NormalizedCardInstallment {
  id: number | string;
  description: string;
  date: string;
  value: number;
  installment: string;
  remaining: number;
  categoryId: number | null;
}

/**
 * The invoice summary in `cards invoice --json --summary` (option B,
 * 2026-10-19). Amounts are R$ with the API's signs (reconciled/unreconciled
 * are the R$ parts of the bill, not counts). A field the API leaves out is
 * null, never a guessed zero; limit comes from the card, as in the web.
 */
export interface NormalizedInvoiceSummary {
  /** Set only on closed invoices (the API sends id only then). */
  id: number | null;
  closed: boolean;
  dueDate: string | null;
  closingDate: string | null;
  previousInvoice: number | null;
  paid: number | null;
  scheduledPayments: number | null;
  expenses: number | null;
  income: number | null;
  total: number | null;
  toPay: number | null;
  reconciled: number | null;
  unreconciled: number | null;
  limit: number | null;
  available: number | null;
}

/**
 * A plastic (plastico) of a credit card: a physical card a purchase is made
 * with, as GET /v1/cadastros/plasticos lists them (the web app's
 * cadastrosDatasource "plasticos"). tipo T is the holder's (titular).
 */
export interface CardPlastic {
  id: number;
  /** The credit card Account. */
  conta: number;
  tipo: string;
  nome: string;
  status?: boolean;
  /**
   * Not sent by GET /v1/cadastros/plasticos (real use 2026-11-09); the web
   * app's select skips any record whose permissoes hide it.
   */
  permissoes?: { visivel: boolean };
}
