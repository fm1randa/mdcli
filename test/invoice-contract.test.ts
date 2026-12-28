import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { cardsRoute } from '../scripts/mock-cards.js';
import { defined } from './defined.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, CHECKING_ACCOUNT, CREDIT_CARD_ACCOUNT, cardInvoice } from './fixtures.js';
import { createHome, MANUAL_AUTH, mutations, offContract, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { SINCE } from './import-harness.js';

// JAR-052: the closing of an invoice decides the due date a card purchase is saved with, and which
// invoices the Import looks for an existing entry in. In another format it was compared as text.
const CURRENT = '/v1/cartoes/202/fatura/2026-01-16';
const PREVIOUS = '/v1/cartoes/202/fatura/2025-12-16';

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [CHECKING_ACCOUNT, CREDIT_CARD_ACCOUNT] });
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on(`GET ${CURRENT}`, cardInvoice('2026-01-16', '2026-01-08'));
  api.on(`GET ${PREVIOUS}`, cardInvoice('2025-12-16', '2025-12-08'));
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

const cli = (...args: string[]) => runCli(args, { home, api });

describe('the invoice closing in another format', () => {
  test.each([
    ['2026-1-11', 'received "2026-1-11"'],
    [null, 'received null'],
    [undefined, 'received nothing (missing field)'],
  ])('entries create refuses %p, names the field and saves nothing', async (fechamento, received) => {
    api.on(`GET ${CURRENT}`, offContract({ ...cardInvoice('2026-01-16', ''), fechamento }));
    api.on('POST /v1/lancamentos', offContract({ id: 9 }));

    const result = await cli('entries', 'create', '-a', '202', '-d', 'Voo', '-v', '10', '-c', '10', '-D', '2026-01-10');

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(`GET ${CURRENT}`);
    expect(result.stderr).toContain(`fechamento: expected a YYYY-MM-DD date, ${received}`);
    expect(mutations(api)).toEqual([]);
  });

  test('entries import list refuses it instead of leaving the earlier invoices out', async () => {
    api.on('GET /v1/integracao/connections', [{ id: 501, status: 'UPDATED', accounts: [{ id: 302, type: 'CONTA CORRENTE', conta: 202 }] }]);
    api.on('GET /v1/lancamentos/duplicidade', {});
    api.on('GET /v1/integracao/account/302/transactions', {
      inicio: '2025-12-01',
      fim: '2026-01-16',
      saldo: 0,
      lancamentos: [{ integrationId: '81818181-1111-4000-8000-000000000001', descricao: 'Compra Teste', valor: -10, data: '2025-12-01', moeda: 1 }],
    });
    const list = () => cli('entries', 'import', 'list', '-a', '202', '--since', SINCE, '--json');
    expect((await list()).exitCode).toBe(0);

    api.on(`GET ${CURRENT}`, offContract({ ...cardInvoice('2026-01-16', ''), fechamento: '08/01/2026' }));
    const result = await list();

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(JSON.parse(result.stderr).error).toContain('fechamento: expected a YYYY-MM-DD date, received "08/01/2026"');
  });
});

// The fields the real API was seen sending on 2026-12-28 (#514). A field the mock leaves out hides a
// contract that names it wrong.
async function answer(path: string): Promise<unknown> {
  return defined(cardsRoute(new Request(`http://mock/api${path}`), `/api${path}`, () => true, () => 1000), path).json();
}

describe('the mock answers a card like the real API', () => {
  test.each([202, 207])('the invoice of card %i, its resumo and each of its items', async (card) => {
    const due = card === 207 ? '2026-03-16' : '2026-01-16';
    const invoice = await answer(`/v1/cartoes/${card}/fatura/${due}`) as { resumo: object; lancamentos: object[] };

    expect(Object.keys(invoice)).toEqual(expect.arrayContaining(['conta', 'pagamentos', 'pagamentosAgendados', 'conciliado', 'nconciliado', 'totalFixo', 'disponivel']));
    expect(Object.keys(invoice.resumo)).toEqual(expect.arrayContaining(['transferencias', 'totalFaturaAtual', 'totalFixo']));
    expect(invoice.lancamentos).toHaveLength(2);
    for (const item of invoice.lancamentos) {
      expect(Object.keys(item)).toEqual(expect.arrayContaining(['dataPrevista', 'dataEfetiva', 'dataCompetencia', 'valorPrevisto', 'valorEfetivo', 'conta', 'plastico', 'tags']));
      expect(item).toMatchObject({ conta: card, dataPrevista: due });
    }
  });

  test('a future installment', async () => {
    expect(await answer('/v1/cartoes/202/parcelasFuturas')).toMatchObject([
      { dataCompetencia: '2026-02-16', dataPrevista: '2026-02-16', valorPrevisto: -250, conta: 202, plastico: null, agenda: { quantidade: 6 } },
    ]);
  });
});
