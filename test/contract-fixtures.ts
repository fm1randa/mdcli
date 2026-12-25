import type { Entry, Rule } from '../src/types/index.js';

// Whole answers in the format the real API was seen sending (#269, #300, #368, #426, #450), with
// synthetic values: every field a contract of src/lib/api names, plus fields the CLI does not model.

const PERMISSIONS = { visivel: true, acoes: { conciliar: true, confirmar: true, editar: true, excluir: true, clonar: true } };

export const CONTRACT_INSTALLMENT = {
  id: 60,
  descricao: 'Curso Teste',
  conciliado: true,
  dataCompetencia: '2026-01-10T00:00:00',
  parcela: '2/6',
  status: 'conciliado',
  tipo: 'd',
  valor: -250,
  valorPrevisto: -250,
  valorEfetivo: -250,
  data: '2026-01-10T00:00:00',
  dataPrevista: '2026-01-10T00:00:00',
  dataEfetiva: '2026-01-10T00:00:00',
  dataCriacao: '2026-01-02T08:30:00',
  exibirCp: true,
  exibirCr: true,
  permissoes: PERMISSIONS,
  estorno: false,
  conta: 201,
  categoria: 10,
  categoriaPai: 0,
  observacoes: 'nota teste',
  ndocumento: 'NF-1',
  lembrete: 0,
  automatico: false,
  regime: 'ca',
  dataReconhecimento: '2026-01-10',
  detalhes: [{ id: '1', descricao: 'Parte Teste', valor: -250, tipo: 'd', estorno: false, categoria: 10 }],
  tags: [501],
  agendaId: 99,
  agenda: { frequencia: 1, intervalo: 'M', quantidade: 6, primeiraData: '2025-12-10' },
  // Not modeled by the CLI: an update sends it back as it came.
  centro: 9,
} satisfies Entry & { centro: number };

export const CONTRACT_TRANSFER = {
  id: 50,
  descricao: 'Reserva Teste',
  conciliado: true,
  status: 'conciliado',
  tipo: 't',
  valor: -300,
  valorPrevisto: -300,
  valorEfetivo: -300,
  valorT: 300,
  valorPrevistoT: 300,
  valorEfetivoT: 300,
  data: '2026-01-15',
  dataPrevista: '2026-01-15',
  dataEfetiva: '2026-01-15',
  permissoes: PERMISSIONS,
  conta: 201,
  contaT: 204,
  transferencia: 51,
  categoria: 30,
  tags: [],
} satisfies Entry;

export const CONTRACT_RULE = {
  id: 71,
  nome: 'mercado teste,feira teste',
  descricao: 'Mercado Teste',
  tipoLancamento: 'd',
  status: true,
  descricaoImportacao: true,
  categoria: 11,
  conta: 201,
  tags: [501],
  contaDestino: null,
  plastico: null,
} satisfies Rule;
