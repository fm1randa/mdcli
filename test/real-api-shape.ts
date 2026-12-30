/** What `typeof` tells of a JSON value, with null and lists apart. */
type JsonType = 'array' | 'boolean' | 'null' | 'number' | 'object' | 'string';

/** The field at each path (`a.b`, `list[].b`) and every type the API sends there, in alphabetical order. */
export type Shape = Readonly<Record<string, readonly JsonType[]>>;

/**
 * The fields of the real API the mock once lacked or sent in another type, as #522 recorded them from
 * a real use: names and types only, never a value. The API is the source here, not scripts/mock-*.ts:
 * change a line after a new sample of the API, never to follow the mock. The sample did not go below
 * `banco`, `credentials`, `creationInfo` and the suggested fields; what is listed there is what the web reads.
 */
export const REAL_API_SHAPE = {
  'GET /v1/integracao/connections': {
    '[].markImportedWindowDays': ['number'],
    '[].statusCheckWindow': ['number'],
    '[].connector.engine': ['string'],
    '[].connector.status': ['null'],
    '[].connector.stable': ['null'],
    '[].connector.banco': ['object'],
    '[].connector.banco.id': ['string'],
    '[].connector.banco.nome': ['string'],
    '[].connector.credentials': ['array'],
    '[].connector.credentials[].name': ['string'],
    '[].connector.credentials[].type': ['string'],
    '[].accounts[].autoImport': ['boolean'],
    '[].accounts[].status': ['number'],
    '[].accounts[].creationInfo': ['object'],
  },
  'GET /v1/cartoes/:id/fatura/:vencimento': {
    'resumo.disponivel': ['null', 'number'],
    'resumo.valorFaturaAnterior': ['null', 'number'],
  },
  'GET /v1/integracao/account/:id/transactions': {
    'lancamentos[]._ca.c.r.conta': ['object'],
    'lancamentos[]._ca.c.r.conta.v': ['number'],
    'lancamentos[]._ca.c.r.descricao': ['object'],
    'lancamentos[]._ca.c.r.descricao.v': ['string'],
    'lancamentos[]._ca.c.r.categoria': ['object'],
    'lancamentos[]._ca.c.r.categoria.v': ['string'],
    'lancamentos[]._ca.c.r.categoria.k': ['array'],
    'lancamentos[]._ca.c.r.categoria.k[].k': ['string'],
    'lancamentos[]._ca.c.r.categoria.k[].v': ['string'],
  },
  'GET /v1/metas/economia': {
    '[].dataSaldo': ['string'],
  },
} as const satisfies Record<string, Shape>;

function jsonType(value: unknown): JsonType {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  const type = typeof value;
  if (type === 'boolean' || type === 'number' || type === 'string' || type === 'object') return type;
  throw new Error(`Not a JSON value: ${type}`);
}

function collect(value: unknown, path: string, found: Map<string, Set<JsonType>>): void {
  const type = jsonType(value);
  found.set(path, (found.get(path) ?? new Set()).add(type));
  if (Array.isArray(value)) for (const item of value) collect(item, `${path}[]`, found);
  else if (typeof value === 'object' && value !== null) {
    for (const [key, field] of Object.entries(value)) collect(field, path === '' ? key : `${path}.${key}`, found);
  }
}

/** The types the parsed JSON `bodies` send at each path `expected` names; an empty list is a field none of them has. */
export function shapeAt(expected: Shape, bodies: readonly unknown[]): Shape {
  const found = new Map<string, Set<JsonType>>();
  for (const body of bodies) collect(body, '', found);
  return Object.fromEntries(Object.keys(expected).map((path) => [path, [...(found.get(path) ?? [])].sort()]));
}
