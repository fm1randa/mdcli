import { describe, expect, test } from 'bun:test';
import { cardsRoute } from '../scripts/mock-cards.js';
import { connectionsRoute } from '../scripts/mock-connections.js';
import { entriesListRoute, entriesRoute } from '../scripts/mock-entries.js';
import { goalsRoute } from '../scripts/mock-goals.js';
import { importRoute } from '../scripts/mock-import.js';
import { defined } from './defined.js';
import { REAL_API_SHAPE, shapeAt, type Shape } from './real-api-shape.js';

// #522: what the real API answers and the mock did not. A mock that differs hides a CLI bug until real use.
// The format is compared with the recorded real one (real-api-shape.ts), never with the mock's own values (JAR-064).
const CARDS = [202, 203, 205, 206, 207];
const accountTipo = (conta: unknown) => (CARDS.some((id) => id === conta) ? 'CARTAOCREDITO' : 'CONTA CORRENTE');

const get = (path: string) => ({ request: new Request(`http://mock/api${path}`), url: new URL(`http://mock/api${path}`) });

interface Invoice {
  lancamentos: { id: number; valor: number; descricao: string }[];
}

function invoiceResponse(card: number, due: string, limit?: number): Response | null {
  const { request, url } = get(`/v1/cartoes/${card}/fatura/${due}`);
  return cardsRoute(request, url.pathname, () => true, () => limit);
}

async function invoice(card: number, due: string): Promise<Invoice> {
  return defined(invoiceResponse(card, due), 'invoice').json() as Promise<Invoice>;
}

async function entry(method: string, id: number): Promise<Response> {
  const path = `/api/v1/lancamentos/${id}`;
  return entriesRoute(new Request(`http://mock${path}`, { method }), path, accountTipo);
}

describe('the mock finds by id every entry it lists', () => {
  test('in the statement, among the import candidates and in the goal statements', async () => {
    const contas = encodeURIComponent(JSON.stringify({ ids: [201, 204, 208] }));
    const { url } = get(`/v2/lancamentos?inicio=2025-01-01&fim=2027-12-31&finalidade=3&contas=${contas}`);
    const statement = await entriesListRoute(url, accountTipo).json() as { list: { id: number }[] };
    const goal = await defined(goalsRoute('GET', get('/v1/metas/economia/7/lancamentos?inicio=2026-01-01&fim=2026-12-31').url), 'goal').json() as { id: number }[];
    const ids = [...statement.list, ...goal].map((row) => row.id);

    expect(ids).toEqual(expect.arrayContaining([70, 4321, 5101, 61]));
    for (const id of ids) expect(await (await entry('GET', id)).json()).toMatchObject({ id });
  });

  test('in the invoices, on the card and invoice that list it', async () => {
    const cardsOf = new Map<number, number[]>();
    // Every invoice from 2025-01 to 2027-12.
    for (let month = 0; month < 36; month += 1) {
      const due = `${2025 + Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}-16`;
      for (const card of CARDS) {
        const { lancamentos } = await invoice(card, due);
        for (const { id, valor, descricao } of lancamentos) {
          cardsOf.set(id, [...(cardsOf.get(id) ?? []), card]);
          expect(await (await entry('GET', id)).json()).toMatchObject({ id, valor, descricao, dataPrevista: due });
        }
      }
    }

    expect([...cardsOf.keys()].sort((a, b) => a - b)).toEqual([1, 2, 6001, 6002, 6003, 7002, 7003, 123456]);
    // Every plain card lists the shared items, so the entry names one of them.
    for (const [id, cards] of cardsOf) expect(cards).toContain((await (await entry('GET', id)).json() as { conta: number }).conta);
  });

  test('to delete it too, and still answers 404 to an id it never lists', async () => {
    expect((await entry('DELETE', 6001)).status).toBe(204);
    expect((await entry('GET', 9999)).status).toBe(404);
  });
});

/** The mock's shape at the fields REAL_API_SHAPE records for `route`, over the answers that together send every type. */
async function mockShape(route: keyof typeof REAL_API_SHAPE, ...answers: (Response | null | undefined)[]): Promise<Shape> {
  return shapeAt(REAL_API_SHAPE[route], await Promise.all(answers.map((answer) => defined(answer, route).json())));
}

describe('the mock answers in the format of the real API', () => {
  test('in every field the real use recorded', async () => {
    const connections = connectionsRoute('GET', '/api/v1/integracao/connections');
    // A card without a limit, on an invoice that paid no previous one, and one with it, on an invoice that did.
    const invoices = [invoiceResponse(202, '2026-11-16'), invoiceResponse(202, '2026-01-16', 1000)];
    const statement = importRoute('GET', get('/v1/integracao/account/301/transactions').url);
    const goals = goalsRoute('GET', get('/v1/metas/economia').url);

    expect({
      'GET /v1/integracao/connections': await mockShape('GET /v1/integracao/connections', connections),
      'GET /v1/cartoes/:id/fatura/:vencimento': await mockShape('GET /v1/cartoes/:id/fatura/:vencimento', ...invoices),
      'GET /v1/integracao/account/:id/transactions': await mockShape('GET /v1/integracao/account/:id/transactions', statement),
      'GET /v1/metas/economia': await mockShape('GET /v1/metas/economia', goals),
    }).toEqual(REAL_API_SHAPE);
  });

  test('every savings goal has a dataSaldo, also before its first movement', async () => {
    const goals = await defined(goalsRoute('GET', get('/v1/metas/economia').url), 'goals').json() as { dataSaldo: unknown }[];

    expect([...new Set(goals.map((goal) => typeof goal.dataSaldo))]).toEqual(['string']);
  });

  // What the mock sent before #522, and a field it stops sending.
  test('a field of another type, and one left out, do not pass for the recorded shape', () => {
    const recorded = { '[].banco': ['object'], '[].stable': ['null'], '[].disponivel': ['null', 'number'], '[].engine': ['string'] } as const;

    expect(shapeAt(recorded, [[{ banco: 'teste', stable: true, disponivel: 10 }, { banco: 'teste', stable: null, disponivel: 0 }]])).toEqual({
      '[].banco': ['string'],
      '[].stable': ['boolean', 'null'],
      '[].disponivel': ['number'],
      '[].engine': [],
    });
  });
});
