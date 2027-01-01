declare const entryIdBrand: unique symbol;
declare const entryIdTextBrand: unique symbol;
declare const occurrenceIdBrand: unique symbol;

/**
 * The numeric ID GET/PUT/DELETE /v1/lancamentos/:id take. POST answers it for
 * most creates, but an occurrence ID for a card purchase and for a future
 * pending entry (#78, #166).
 */
export type EntryId = number & { readonly [entryIdBrand]: true };

/** The same entry ID, answered as a decimal string; `entries create` keeps it as it came. */
export type EntryIdText = string & { readonly [entryIdTextBrand]: true };

/** "<series>A<date>", what POST answers for a card purchase or a future pending entry. */
export type OccurrenceId = string & { readonly [occurrenceIdBrand]: true };

interface EntryPermissions {
  visivel: boolean;
  acoes: {
    conciliar: boolean;
    confirmar: boolean;
    editar: boolean;
    excluir: boolean;
    clonar: boolean;
  };
}

interface EntryDetail {
  id: string;
  descricao: string;
  valor: number;
  tipo: 'd' | 'r' | 't';
  estorno: boolean;
  categoria: number;
}

export interface EntryAgenda {
  frequencia: number;
  intervalo: string;
  quantidade: number;
  primeiraData: string;
  /** Number of the first installment, as on create (--first-installment). */
  inicial?: number;
}

/**
 * What a statement row (Entry) and an invoice item (CardInvoiceEntry) share.
 * Each one narrows the fields it always carries or never sends as null.
 */
export interface EntryCore {
  id: number | string;
  descricao: string;
  valor: number;
  data: string;
  /** d expense, r income, t transfer, p invoice payment (real use 2026-10-19). */
  tipo?: 'd' | 'r' | 't' | 'p';
  /** pendente/agendado: not confirmed (planned date up to today / future). */
  status?: 'conciliado' | 'confirmado' | 'nconciliado' | 'pendente' | 'agendado';
  conta?: number;
  categoria?: number | null;
  parcela?: string | null;
  dataPrevista?: string;
  dataCompetencia?: string | null;
  dataEfetiva?: string | null;
  valorPrevisto?: number;
  valorEfetivo?: number | null;
  /** The other side of a transfer or an invoice payment: its account and planned value. */
  contaT?: number;
  valorPrevistoT?: number;
  /** Other side's id on a transfer or an invoice payment. An expense or income omits the key. */
  transferencia?: number;
  /** null: on a card without a holder plastic, as update --account saves it. */
  plastico?: number | null;
  observacoes?: string;
  ndocumento?: string;
  tags?: number[];
  agendaId?: number | null;
  agenda?: EntryAgenda;
  /** A card purchase on a closed invoice (the web's "ff" filter); its account is locked. */
  fatura?: number;
}

export interface Entry extends EntryCore {
  conciliado?: boolean;
  status: NonNullable<EntryCore['status']>;
  dataPrevista: string;
  dataCriacao?: string;
  exibirCp?: boolean;
  exibirCr?: boolean;
  permissoes?: EntryPermissions;
  estorno?: boolean;
  conta: number;
  categoriaPai?: number;
  lembrete?: number;
  automatico?: boolean;
  regime?: string;
  dataReconhecimento?: string;
  detalhes?: EntryDetail[];
  valorT?: number;
  /** null: a transfer with Confirmado off, as valorEfetivo. */
  valorEfetivoT?: number | null;
  plasticoT?: number;
  /** Savings goal of a transfer's destination side (a deposit). */
  metaEconomiaDestino?: number;
  /** Savings goal of a transfer's origin side (a withdrawal). */
  metaEconomiaOrigem?: number;
  /** Savings goal of an expense or income; the web also reads it as the goal of the half it is on. */
  metaEconomia?: number | null;
  projecaoFatura?: number;
}

/**
 * A row of GET /v2/lancamentos. An invoice projection (projecaoFatura) comes
 * without an ID, and a row may come without its planned date, where data is
 * the date the CLI shows. Entries grouped by a conciliation come as one row
 * whose ID is text, "<number>GL<date>" (#554). GET /v1/lancamentos/:id
 * answers a whole Entry.
 */
export type ListedEntry = Omit<Entry, 'id' | 'dataPrevista'> & {
  id?: Entry['id'] | string | null;
  dataPrevista?: string | null;
};

export interface EntriesResponse {
  list: ListedEntry[];
  /** Without a total, a page shorter than the requested size is the last one. */
  meta?: {
    total?: number;
    page: number;
    pageSize: number;
  };
}

export interface EntriesParams {
  accountIds: number[];
  startDate: string;
  endDate: string;
  includeFaturas?: boolean;
  pageSize?: number;
  page?: number;
  categoryIds?: number[];
  tagIds?: number[];
  keywords?: string;
  value?: number;
  status?: number;
  entryType?: number;
  /** tipoRepeticao bitmask: 1 single, 2 installment, 4 fixed. */
  repetition?: number;
  /** The web reports' regime: ca (cash) or co (accrual); undefined = not sent. */
  regime?: ApiRegime;
}

export type ApiRegime = 'ca' | 'co';

/** unknown: a label the CLI does not know (see entries show --raw). */
export type EntryStatus = 'reconciled' | 'confirmed' | 'pending' | 'scheduled' | 'unknown';
export type EntryRepetition = 'single' | 'installment' | 'fixed';

export interface NormalizedEntry {
  id: number | string;
  description: string;
  /** Planned date (dataPrevista), YYYY-MM-DD. */
  date: string;
  value: number;
  type: 'expense' | 'income' | 'transfer' | 'invoice' | 'payment';
  status: EntryStatus;
  accountId: number;
  categoryId: number | null;
  installment: string | null;
  repetition: EntryRepetition;
  /** agendaId: the series an occurrence belongs to. */
  seriesId: number | null;
  effectiveDate: string | null;
  competenceDate: string | null;
  /** The other account of a transfer (contaT). */
  transferAccountId: number | null;
  /**
   * The savings goal the entry is linked to (a deposit, a withdrawal, or an
   * expense or income); normalizeEntry always sets it, null without a goal.
   * Optional so summary inputs built by hand need not name it.
   */
  savingsGoalId?: number | null;
  tagIds: number[];
  notes: string;
  documentNumber: string | null;
}

interface CreateEntryStatus {
  confirmado: boolean;
  conciliado: boolean;
}

export interface CreateEntryAgenda {
  /** f = fixed (repeats with the same value), p = installments (parcelada). */
  repeticao: 'f' | 'p';
  intervalo: 'd' | 'w' | 'M' | 'y';
  quantidade: number;
  frequencia: number;
  inicial: number;
}

/** One installment of a parcelada series, as the web app sends it. */
export interface CreateEntryInstallment {
  valor: number;
  data: string;
}

export interface CreateEntryPayload {
  descricao: string;
  tipo: 'd' | 'r' | 't';
  status: CreateEntryStatus;
  exibirCp: boolean;
  exibirCr: boolean;
  automatico: boolean;
  lembrete: number;
  anexos: unknown[];
  agenda?: CreateEntryAgenda;
  parcelas?: CreateEntryInstallment[];
  '#': string | null;
  /** Every entry but a transfer, which names contaOrigem/contaDestino instead. */
  conta?: string;
  contaOrigem?: number;
  contaDestino?: number;
  inicio: string;
  fim: string;
  i: string;
  valor: number;
  data: string;
  base: string | null;
  categoria: number | null;
  metaEconomia: number | null;
  /** A transfer into a savings goal (a deposit): the goal uses the destination account. */
  metaEconomiaDestino?: number;
  /** A transfer out of a savings goal (a withdrawal): the goal uses the origin account. */
  metaEconomiaOrigem?: number;
  observacoes: string;
  tags: number[];
  transferencia: boolean;
  conciliado: boolean;
  dataEfetiva: string | null;
  /** A card purchase's purchase date, or the --accrual-date of any other entry. */
  dataCompetencia?: string;
  dataPrevista: string;
  /** A transfer to a card: the due date of the invoice it pays. */
  dataPrevistaDestino?: string;
  valorEfetivo: number | null;
  valorPrevisto: number;
  /** The fields the usage settings add (entries create --document, --contact, ...); each is left out unless given. */
  ndocumento?: string;
  contato?: number;
  centro?: number;
  forma?: number;
  projeto?: number;
  /** Transfers: the destination half's value (positive). */
  valorT?: number;
  valorPrevistoT?: number;
  valorEfetivoT?: number | null;
}

export interface CreateEntryResponse {
  /**
   * An entry ID, except for a card purchase or a future pending entry, where
   * POST answers an occurrence ID: see entries/entry-id.ts. It stays unbranded
   * because nothing checked it on the way in; `entries create` resolves it
   * before printing, and `ResolvedCreateEntry` is what its output accepts.
   */
  id: number | string;
  descricao: string;
  conciliado: boolean;
  /** Only a card purchase carries the purchase date. */
  dataCompetencia: string | null;
  status: string;
  tipo: 'd' | 'r' | 't' | 'p';
  valor: number;
  valorPrevisto: number;
  /** null: Confirmado is off (a pending or scheduled entry). */
  valorEfetivo: number | null;
  data: string;
  /** The status line falls back to data without it. */
  dataPrevista?: string | null;
  /** null: Confirmado is off (a pending or scheduled entry). */
  dataEfetiva: string | null;
  dataCriacao: string;
  exibirCp: boolean;
  exibirCr: boolean;
  permissoes: EntryPermissions;
  estorno: boolean;
  conta: number;
  categoria: number | null;
  tags: number[];
  observacoes: string;
  lembrete: string;
  automatico: boolean;
}

/** Fields every PUT /v1/lancamentos/:id sets, transfer or not. */
interface UpdateEntryFields {
  id: number;
  descricao: string;
  /** Sent as an object; the entry arrives with a label instead. */
  status: { confirmado: boolean; conciliado: boolean };
  valor: number;
  valorPrevisto: number;
  /** null: Confirmado turned off (the entry is scheduled again). */
  valorEfetivo?: number | null;
  dataPrevista: string;
  dataEfetiva?: string | null;
  categoria: number | null;
  tags: number[];
  observacoes: string;
  ndocumento: string;
  lembrete: number;
  automatico: boolean;
  exibirCp: boolean;
  exibirCr: boolean;
  conciliado?: boolean;
  /** Series scope: true "Neste e em todos na sequência", false "Apenas neste". */
  todos?: boolean;
}

/**
 * PUT of any entry but a transfer. The API rejects the PUT when a field it
 * sent is missing (#10), so the whole entry goes back with the changes on
 * top: every Entry field, reshaped where the PUT differs from the GET.
 */
export interface UpdateEntryPayload extends Omit<Entry, keyof UpdateEntryFields | 'transferencia' | 'plastico'>, UpdateEntryFields {
  /** null: moved to a card without a holder plastic (update --account). */
  plastico?: number | null;
  /** A boolean, unlike the GET's number: the web app's save sends true for tipo t or p, else false. */
  transferencia: boolean;
  estorno: boolean;
  metaEconomia: number | null;
  agenda?: EntryAgenda;
}

/**
 * PUT of a transfer: the API refuses the echoed entry, so it is listed field
 * by field, on the origin side, marked transferencia: true and without tipo
 * (see buildTransferPayload).
 */
export interface UpdateTransferPayload
  extends UpdateEntryFields,
    Partial<Pick<Entry, 'dataCompetencia' | 'parcela' | 'agendaId' | 'regime' | 'estorno' | 'detalhes' | 'metaEconomiaDestino' | 'metaEconomiaOrigem' | 'categoriaPai' | 'plastico'>> {
  transferencia: true;
  /** A transfer also carries confirmado at the top. */
  confirmado: boolean;
  conta: number;
  contaT: number;
  contaOrigem: number;
  contaDestino: number;
  valorT: number;
  valorPrevistoT: number;
  valorEfetivoT?: number | null;
  data: string;
}
