import type { Entry } from '../../types/index.js';
import { date, either, flag, listOf, nullable, number, object, oneOf, optional, text, type Contract } from './contract.js';

/** What says whether an entry is an occurrence of a series, and so the scope of a change to it. */
export type SeriesLink = Pick<Entry, 'agendaId' | 'parcela'>;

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
  status: oneOf('conciliado', 'confirmado', 'nconciliado', 'pendente', 'agendado'),
  tipo: optional(oneOf('d', 'r', 't', 'p')),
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
