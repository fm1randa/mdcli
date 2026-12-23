import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, category, CHECKING_ACCOUNT, CREDIT_CARD_ACCOUNT } from './fixtures.js';
import { serveCreate } from './entry-routes.js';

// Issue #473: the web's entry form writes a transfer whose destination is a card as the payment of its
// invoice (mdb.js 45940-45955, 46109-46118, 46380-46385). Expected values are written out by hand.
let api: MockApi;
let home: TestHome;

const CARD = { ...CREDIT_CARD_ACCOUNT, fechamento: 8, proximoVencimento: '2026-01-16T00:00:00' };
const toCards = {
  visivel: true,
  acoes: { editar: false, excluir: false },
  lancamento: { tipo: { c: 'in', v: ['t'] }, contaDestino: { tipo: { c: 'in', v: ['CARTAOCREDITO'] } } },
};

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/cadastros/contas', {
    ...ACCOUNTS_RESPONSE,
    items: [CHECKING_ACCOUNT, CARD, { ...CARD, id: 212, nome: 'Cartão Teste Dois' }, { ...CARD, id: 213, nome: 'Cartão Dolar', moeda: 2 }],
  });
  api.on('GET /v1/cadastros/categorias', {
    ...CATEGORIES_RESPONSE,
    items: [...CATEGORIES_RESPONSE.items, category(31, 'Pagamento de cartão', 't', { sistema: true, tipoL: 18, permissoes: toCards })],
  });
  serveCreate(api, 9, { descricao: 'Fatura', valor: -300, data: '2026-01-05', status: 'conciliado' });
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

const pay = (from: string, to: string, ...args: string[]) =>
  runCli(['entries', 'create', '-a', from, '-T', 'transfer', '--to-account', to, '-d', 'Fatura', '-v', '300', '--json', ...args], { home, api });

describe('entries create -T transfer to a credit card', () => {
  test('sends the payment as the web form does: card category, invoice due date and competence', async () => {
    const result = await pay('201', '202', '-D', '2026-01-05');

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    const [request] = mutations(api);
    expect(request?.body).toMatchObject({
      tipo: 't',
      transferencia: true,
      contaOrigem: 201,
      contaDestino: 202,
      categoria: 31,
      valor: -300,
      valorT: 300,
      dataPrevista: '2026-01-05',
      dataEfetiva: '2026-01-05',
      dataCompetencia: '2026-01-05',
      dataPrevistaDestino: '2026-01-16',
      status: { confirmado: true, conciliado: true },
    });
    expect(request?.body).not.toHaveProperty('conta');
    expect(request?.body).not.toHaveProperty('plastico');
  });

  test('from the closing day on, the payment goes to the next invoice', async () => {
    const result = await pay('201', '202', '-D', '2026-01-08', '-c', '31');

    expect(result.exitCode).toBe(0);
    expect(mutations(api)[0]?.body).toMatchObject({ categoria: 31, dataPrevistaDestino: '2026-02-16' });
  });

  test('a series that starts past installment 1 pays the invoice of that installment', async () => {
    const result = await pay('201', '202', '-D', '2026-01-05', '-i', '10', '--first-installment', '3');

    expect(result.exitCode).toBe(0);
    expect(mutations(api)[0]?.body).toMatchObject({ dataPrevistaDestino: '2026-03-16' });
  });

  test.each([
    ['a category the web does not offer for a card', '201', '202', ['-c', '30'], 'Category "Transferência" (30) does not apply to a payment to a credit card'],
    ['an expense category', '201', '202', ['-c', '10'], 'Category "Alimentação" (10) does not apply to a payment to a credit card'],
    ['--accrual-date, which the web sets to the date', '201', '202', ['--accrual-date', '2025-12-31'], '--accrual-date does not apply to a credit card'],
    ['a transfer between two cards', '202', '212', [], 'Transfers out of a credit card are not supported'],
    ['a card in another currency', '201', '213', [], 'different currencies'],
  ])('refuses %s, and nothing is written', async (_case, from, to, args, message) => {
    const result = await pay(from, to, '-D', '2026-01-05', ...args);

    expect(result.exitCode).toBe(1);
    expect((JSON.parse(result.stderr) as { error: string }).error).toContain(message);
    expect(mutations(api)).toEqual([]);
  });
});

describe('entries list: the type of an invoice item the API sends without one', () => {
  test('comes from the sign, and zero is income as in the web', async () => {
    api.on('GET /v2/lancamentos', { list: [], meta: { total: 0, page: 1, pageSize: 200 } });
    api.on('GET /v1/cartoes/202/fatura/2026-01-16', {
      vencimento: '2026-01-16',
      fechamento: '2026-01-08',
      valor: -10,
      lancamentos: [
        { id: 1, descricao: 'Compra', valor: -10, data: '2026-01-05' },
        { id: 2, descricao: 'Zerado', valor: 0, data: '2026-01-05' },
        { id: 3, descricao: 'Credito', valor: 5, data: '2026-01-05' },
      ],
    });

    const result = await runCli(['entries', 'list', '-a', '202', '-f', '2026-01-01', '-t', '2026-01-31', '--json'], { home, api });

    expect(result.exitCode).toBe(0);
    const types = Object.fromEntries((JSON.parse(result.stdout) as { id: number; type: string }[]).map((e) => [e.id, e.type]));
    expect(types).toEqual({ 1: 'expense', 2: 'income', 3: 'income' });
  });
});
