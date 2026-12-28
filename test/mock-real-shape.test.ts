import { describe, expect, test } from 'bun:test';
import { cardsRoute } from '../scripts/mock-cards.js';
import { connectionsRoute } from '../scripts/mock-connections.js';
import { entriesListRoute, entriesRoute } from '../scripts/mock-entries.js';
import { goalsRoute } from '../scripts/mock-goals.js';
import { importRoute } from '../scripts/mock-import.js';
import { defined } from './defined.js';

// #522: what the real API answers and the mock did not. A mock that differs hides a CLI bug until real use.
const CARDS = [202, 203, 205, 206, 207];
const accountTipo = (conta: unknown) => (CARDS.some((id) => id === conta) ? 'CARTAOCREDITO' : 'CONTA CORRENTE');

const get = (path: string) => ({ request: new Request(`http://mock/api${path}`), url: new URL(`http://mock/api${path}`) });

interface Invoice {
  lancamentos: { id: number; valor: number }[];
  resumo: unknown;
}

async function invoice(card: number, due: string, limit?: number): Promise<Invoice> {
  const { request, url } = get(`/v1/cartoes/${card}/fatura/${due}`);
  return defined(cardsRoute(request, url.pathname, () => true, () => limit), 'invoice').json() as Promise<Invoice>;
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
    const found: number[] = [];
    // Every invoice from 2025-01 to 2027-12.
    for (let month = 0; month < 36; month += 1) {
      const due = `${2025 + Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}-16`;
      for (const card of CARDS) {
        const { lancamentos } = await invoice(card, due);
        for (const { id, valor } of lancamentos) {
          found.push(id);
          expect(await (await entry('GET', id)).json()).toMatchObject({ id, valor, dataPrevista: due });
        }
      }
    }

    expect([...new Set(found)].sort((a, b) => a - b)).toEqual([1, 2, 6001, 6002, 6003, 7002, 7003, 123456]);
    expect(await (await entry('GET', 6003)).json()).toMatchObject({ conta: 206, descricao: 'Outra Farmacia', status: 'nconciliado' });
  });

  test('to delete it too, and still answers 404 to an id it never lists', async () => {
    expect((await entry('DELETE', 6001)).status).toBe(204);
    expect((await entry('GET', 9999)).status).toBe(404);
  });
});

describe('the mock answers in the format of the real API', () => {
  test('the connector carries its bank as an object, its credentials and null flags', async () => {
    const [connection] = await defined(connectionsRoute('GET', '/api/v1/integracao/connections'), 'connections').json() as { connector: unknown }[];

    expect(connection.connector).toMatchObject({ banco: { id: 'teste', nome: 'Banco Teste' }, status: null, stable: null, credentials: [{ type: 'text' }] });
  });

  test('the resumo has null for the limit left and the previous bill it does not know', async () => {
    expect((await invoice(202, '2026-11-16')).resumo).toMatchObject({ disponivel: null, valorFaturaAnterior: null });
    expect((await invoice(202, '2026-01-16', 1000)).resumo).toMatchObject({ disponivel: 912.5, valorFaturaAnterior: -100 });
  });

  test('the income suggestion of a statement row names account, description and keywords', async () => {
    const { url } = get('/v1/integracao/account/301/transactions');
    const { lancamentos } = await defined(importRoute('GET', url), 'statement').json() as { lancamentos: { _ca: { c: unknown } }[] };

    expect(lancamentos[0]._ca.c).toEqual({ r: { categoria: { v: '20', k: [{ k: 'padaria', v: 'padaria' }] }, conta: { v: 201 }, descricao: { v: 'Padaria' } } });
  });

  test('every savings goal has a dataSaldo, also before its first movement', async () => {
    const goals = await defined(goalsRoute('GET', get('/v1/metas/economia').url), 'goals').json() as { dataSaldo: unknown }[];

    expect(goals.map((goal) => goal.dataSaldo)).toEqual(['2026-11-05', '2026-05-10', '2026-03-01', '2026-01-01', '2026-11-01']);
  });
});
