import type { CardInvoiceEntry, Entry, EntryCore, ListedEntry } from '../../types/index.js';
import type { Decoded } from '../unknown-value.js';
import { date, either, flag, listOf, nullable, number, object, oneOf, optional, text, type Contract } from './contract.js';

/** What says whether an entry is an occurrence of a series, and so the scope of a change to it. */
export type SeriesLink = Pick<Entry, 'agendaId' | 'parcela'>;

const STATUS = oneOf('conciliado', 'confirmado', 'nconciliado', 'pendente', 'agendado');
const TYPE = oneOf('d', 'r', 't', 'p');

export const SERIES_LINK_CONTRACT: Contract<SeriesLink> = {
  agendaId: optional(nullable(number)),
  parcela: optional(nullable(text)),
};

/**
 * GET /v1/lancamentos/:id. null is accepted where the CLI itself saves null (plastico, the effective
 * date and values, categoria, metaEconomia): the entry comes back with what was saved.
 */
export const ENTRY_CONTRACT: Contract<Entry> = {
  ...SERIES_LINK_CONTRACT,
  id: either(text, number),
  descricao: text,
  conciliado: optional(flag),
  dataCompetencia: optional(nullable(date)),
  status: STATUS,
  tipo: optional(TYPE),
  valor: number,
  valorPrevisto: optional(number),
  valorEfetivo: optional(nullable(number)),
  data: date,
  dataPrevista: date,
  dataEfetiva: optional(nullable(date)),
  dataCriacao: optional(text),
  exibirCp: optional(flag),
  exibirCr: optional(flag),
  permissoes: optional(object({
    visivel: flag,
    acoes: object({ conciliar: flag, confirmar: flag, editar: flag, excluir: flag, clonar: flag }),
  })),
  estorno: optional(flag),
  conta: number,
  categoria: optional(nullable(number)),
  categoriaPai: optional(number),
  plastico: optional(nullable(number)),
  observacoes: optional(text),
  ndocumento: optional(text),
  lembrete: optional(number),
  automatico: optional(flag),
  regime: optional(text),
  dataReconhecimento: optional(date),
  detalhes: optional(listOf(object({
    id: text, descricao: text, valor: number, tipo: oneOf('d', 'r', 't'), estorno: flag, categoria: number,
  }))),
  tags: optional(listOf(number)),
  agenda: optional(object({
    frequencia: number, intervalo: text, quantidade: number, primeiraData: date, inicial: optional(number),
  })),
  valorT: optional(number),
  valorPrevistoT: optional(number),
  valorEfetivoT: optional(nullable(number)),
  plasticoT: optional(number),
  contaT: optional(number),
  transferencia: optional(number),
  metaEconomiaDestino: optional(number),
  metaEconomiaOrigem: optional(number),
  metaEconomia: optional(nullable(number)),
  projecaoFatura: optional(number),
  fatura: optional(number),
};

// A row of a list in two contracts (decodeRecords): what a list filters, groups and adds up by, and what it only shows.

const ROW_COUNTED: Contract<Pick<EntryCore, 'descricao' | 'valor' | 'data' | 'tipo' | 'categoria' | 'parcela' | 'tags' | 'observacoes' | 'dataCompetencia'>> = {
  descricao: text,
  valor: number,
  data: date,
  tipo: optional(TYPE),
  categoria: optional(nullable(number)),
  parcela: optional(nullable(text)),
  tags: optional(listOf(number)),
  observacoes: optional(text),
  dataCompetencia: optional(nullable(date)),
};

type RowShown = Pick<Entry, 'ndocumento' | 'agendaId' | 'dataEfetiva' | 'contaT' | 'metaEconomia' | 'metaEconomiaOrigem' | 'metaEconomiaDestino'>;
const ROW_SHOWN: Contract<RowShown> = {
  ndocumento: optional(text),
  agendaId: optional(nullable(number)),
  dataEfetiva: optional(nullable(date)),
  contaT: optional(number),
  metaEconomia: optional(nullable(number)),
  metaEconomiaOrigem: optional(number),
  metaEconomiaDestino: optional(number),
};

type StatementCounted = Pick<ListedEntry, 'id' | 'descricao' | 'valor' | 'data' | 'dataPrevista' | 'tipo' | 'conta' | 'categoria' | 'parcela' | 'tags' | 'observacoes' | 'dataCompetencia' | 'projecaoFatura'>;
type StatementShown = RowShown & Pick<ListedEntry, 'status'>;
/** A row of GET /v2/lancamentos, or of a savings goal's statement. */
export type ReadEntry = StatementCounted & Decoded<StatementShown>;

export const STATEMENT_COUNTED: Contract<StatementCounted> = {
  ...ROW_COUNTED,
  id: optional(nullable(either(text, number))),
  dataPrevista: optional(nullable(date)),
  conta: number,
  projecaoFatura: optional(number),
};
export const STATEMENT_SHOWN: Contract<StatementShown> = { ...ROW_SHOWN, status: STATUS };

type InvoiceCounted = Pick<EntryCore, 'id' | 'descricao' | 'valor' | 'data' | 'dataPrevista' | 'tipo' | 'conta' | 'categoria' | 'parcela' | 'tags' | 'observacoes' | 'dataCompetencia'>;
type InvoiceShown = RowShown & Pick<CardInvoiceEntry, 'status'>;
/** An item of an invoice. */
export type ReadInvoiceItem = InvoiceCounted & Decoded<InvoiceShown>;

export const INVOICE_ITEM_COUNTED: Contract<InvoiceCounted> = {
  ...ROW_COUNTED,
  id: either(text, number),
  dataPrevista: optional(date),
  conta: optional(number),
};
export const INVOICE_ITEM_SHOWN: Contract<InvoiceShown> = { ...ROW_SHOWN, status: optional(STATUS) };
