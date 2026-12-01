import type { RulesResponse } from '../src/types/index.js';
import { json } from './mock-http.js';

// GET /v1/regras: every fill rule, as a bare array. The web app loads it
// through cadastrosDatasource "regras", the one registry outside /cadastros
// (mdb.js), with paginate=false. Synthetic values in the real shape
// (issue #373 dogfooding): a transfer rule carries contaDestino, a card rule
// plastico; nome holds the keywords and may repeat descricao. Listed out of
// the web order on purpose: the CLI sorts them as the web does.
const RULES_PATH = '/api/v1/regras';

const MOCK_RULES: RulesResponse = [
  { id: 75, nome: 'assinatura antiga', descricao: 'Assinatura Antiga', tipoLancamento: 'd', status: false, descricaoImportacao: null, categoria: 40, conta: null, tags: [502] },
  { id: 73, nome: 'pix reserva,Reserva', descricao: 'Reserva', tipoLancamento: 't', status: true, descricaoImportacao: 'PIX RESERVA TESTE', categoria: 30, conta: 201, tags: [], contaDestino: 204 },
  { id: 72, nome: 'Salário', descricao: 'Salário', tipoLancamento: 'r', status: true, descricaoImportacao: null, categoria: 20, conta: 201, tags: [] },
  { id: 74, nome: 'padaria teste', descricao: 'Padaria', tipoLancamento: 'd', status: true, descricaoImportacao: 'PADARIA TESTE', categoria: 10, conta: 205, tags: [], plastico: 63 },
  { id: 71, nome: 'mercado teste, supermercado', descricao: 'Mercado', tipoLancamento: 'd', status: true, descricaoImportacao: 'MERCADO TESTE LTDA', categoria: 11, conta: 201, tags: [501] },
];

export function rulesRoute(method: string, pathname: string): Response | undefined {
  if (method !== 'GET' || pathname !== RULES_PATH) return undefined;
  return json<'GET /v1/regras'>(MOCK_RULES);
}
