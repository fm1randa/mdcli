import { parseId } from '../src/utils/parse.js';
import type { Rule, RulesResponse } from '../src/types/index.js';
import { badRequest, json, notFound, readJsonBody, type Body } from './mock-http.js';

// GET /v1/regras: every fill rule, as a bare array. The web app loads it
// through cadastrosDatasource "regras", the one registry outside /cadastros
// (mdb.js), with paginate=false. Synthetic values in the real shape
// (issue #373): a transfer rule carries contaDestino, a card rule
// plastico; nome holds the keywords and may repeat descricao. Listed out of
// the web order on purpose: the CLI sorts them as the web does.
const RULES_PATH = '/api/v1/regras';

const MOCK_RULES: RulesResponse = [
  { id: 75, nome: 'assinatura antiga', descricao: 'Assinatura Antiga', tipoLancamento: 'd', status: false, descricaoImportacao: false, categoria: 40, conta: null, tags: [502] },
  { id: 73, nome: 'pix reserva,Reserva', descricao: 'Reserva', tipoLancamento: 't', status: true, descricaoImportacao: true, categoria: 30, conta: 201, tags: [], contaDestino: 204 },
  { id: 72, nome: 'Salário', descricao: 'Salário', tipoLancamento: 'r', status: true, descricaoImportacao: false, categoria: 20, conta: 201, tags: [] },
  { id: 74, nome: 'padaria teste', descricao: 'Padaria', tipoLancamento: 'd', status: true, descricaoImportacao: true, categoria: 10, conta: 205, tags: [], plastico: 63 },
  { id: 71, nome: 'mercado teste, supermercado', descricao: 'Mercado', tipoLancamento: 'd', status: true, descricaoImportacao: true, categoria: 11, conta: 201, tags: [501] },
];

const RULE_ID = /^\/api\/v1\/regras\/(\d+)$/;

/** Fields every PUT carries, typed as the real body captured in #450 (descricaoImportacao a boolean). */
const FIELD_TYPES: Record<string, (value: unknown) => boolean> = {
  id: (value) => typeof value === 'number',
  nome: (value) => typeof value === 'string' && value !== '',
  descricao: (value) => typeof value === 'string',
  tipoLancamento: (value) => value === 'd' || value === 'r' || value === 't',
  status: (value) => typeof value === 'boolean',
  descricaoImportacao: (value) => typeof value === 'boolean',
  categoria: (value) => value === null || typeof value === 'number',
  conta: (value) => value === null || typeof value === 'number',
  tags: (value) => Array.isArray(value) && value.every((tag) => typeof tag === 'number'),
};

/** The fields of a PUT body that are missing or mistyped; the web sends the rule it read with the changes, never a part. */
function wrongFields(body: Body, id: number): string[] {
  const wrong = Object.entries(FIELD_TYPES).filter(([field, valid]) => !valid(body[field])).map(([field]) => field);
  return body.id === id || wrong.includes('id') ? wrong : [...wrong, `id (the path says ${id})`];
}

function isWholeRule(body: Body, id: number): body is Body & Rule {
  return wrongFields(body, id).length === 0;
}

/**
 * PUT /v1/regras/:id: the web app sends the whole rule (regrasService.update,
 * captured in #450). The mock refuses a partial body and echoes the rule; it
 * keeps no state, so the GET still lists the rules above.
 */
async function updateRoute(req: Request, id: number): Promise<Response> {
  if (!MOCK_RULES.some((rule) => rule.id === id)) return notFound();
  const body = await readJsonBody(req);
  if (body instanceof Response) return body;
  if (!isWholeRule(body, id)) return badRequest(`expected the whole rule; missing or mistyped: ${wrongFields(body, id).join(', ')}`);
  return json<`PUT /v1/regras/${number}`>(body);
}

export async function rulesRoute(req: Request, pathname: string): Promise<Response | undefined> {
  if (req.method === 'GET' && pathname === RULES_PATH) return json<'GET /v1/regras'>(MOCK_RULES);
  const [, ruleId] = pathname.match(RULE_ID) ?? [];
  const id = ruleId === undefined ? undefined : parseId(ruleId);
  if (req.method === 'PUT' && id !== undefined) return updateRoute(req, id);
  return undefined;
}
