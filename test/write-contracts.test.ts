import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { BUDGET_EXTRA_CATEGORIES } from './budget-fixtures.js';
import { CONTRACT_INSTALLMENT, CONTRACT_RULE } from './contract-fixtures.js';
import { entryAnswer } from './entry-routes.js';
import { ACCOUNTS_RESPONSE, cardInvoice, CATEGORIES_RESPONSE, category, CHECKING_ACCOUNT, CREDIT_CARD_ACCOUNT, entriesPage, SAVINGS_ACCOUNT, SAVINGS_GOALS, TAG_WORK } from './fixtures.js';
import { createHome, MANUAL_AUTH, mutations, offContract, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';

// #550: a registry field that reaches a request, or decides one, stops the write when it comes in
// another format. A write that already happened is never reported as "nothing was saved".
const INVOICE = '/v1/cartoes/202/fatura/2026-01-16';
const CARD = { ...CREDIT_CARD_ACCOUNT, contada: 201, fechamento: 8 };
const PLASTIC = { id: 63, nome: 'Plástico Teste', conta: 202, tipo: 't', status: true, permissoes: { visivel: true } };
const TRANSFER_CATEGORY = CATEGORIES_RESPONSE.items[3];
const OCCURRENCE = '6f9619ff-8b86-d011-b42d-00c04fc964ff';

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  accounts(CHECKING_ACCOUNT, CARD, SAVINGS_ACCOUNT);
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/cadastros/tags', [TAG_WORK]);
  api.on('GET /v1/cadastros/plasticos', [PLASTIC]);
  api.on('GET /v1/metas/economia', SAVINGS_GOALS);
  api.on('GET /v1/lancamentos/60', CONTRACT_INSTALLMENT);
  api.on('GET /v1/regras', [CONTRACT_RULE]);
  api.on(`GET ${INVOICE}`, { ...cardInvoice('2026-01-16', '2026-01-08', -300) });
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

const cli = (...args: string[]) => runCli(args, { home, api });
const writes = () => mutations(api).map((request) => `${request.method} ${request.path}`);
const accounts = (...items: unknown[]) => api.on('GET /v1/cadastros/contas', offContract({ ...ACCOUNTS_RESPONSE, items }));
const accountTypes = (...tipos: unknown[]) => api.on('GET /v1/cadastros/contas', offContract({ items: [CHECKING_ACCOUNT, CARD], meta: { tipos } }));
const categories = (...items: unknown[]) => api.on('GET /v1/cadastros/categorias', offContract({ ...CATEGORIES_RESPONSE, items }));
const plastic = (drift: object) => api.on('GET /v1/cadastros/plasticos', offContract([{ ...PLASTIC, ...drift }]));
const goal = (drift: object) => api.on('GET /v1/metas/economia', offContract([{ ...SAVINGS_GOALS[1], ...drift }]));

const TRANSFER = ['entries', 'create', '--type', 'transfer', '-a', '201', '--to-account', '204', '-d', 'X', '-v', '10', '-D', '2026-01-10'];
const TO_CARD = ['entries', 'update', '60', '-a', '202', '--scope', 'this'];

describe('a write stops on a registry field in another format', () => {
  test.each<[string, string[], () => void, string]>([
    ['accounts update, a field it sends back', ['accounts', 'update', '201', '--name', 'Nova'], () => accounts({ ...CHECKING_ACCOUNT, saldoInicial: '0' }), '[id=201].saldoInicial: expected a number, received "0"'],
    ['accounts update, an account without a readable id', ['accounts', 'update', '201', '--name', 'Nova'], () => accounts(SAVINGS_ACCOUNT, { ...CHECKING_ACCOUNT, id: '201' }), '[1].id: expected a number, received "201"'],
    ['accounts update, the group of the type', ['accounts', 'update', '201', '--name', 'Nova'], () => accountTypes({ id: 100, nome: 'Conta Corrente', grupobp: '50' }), '[id=100].grupobp: expected a number, received "50"'],
    ['accounts update, the liquidity of the new type', ['accounts', 'update', '201', '--type', '122'], () => accountTypes({ id: 122, nome: 'Poupança', liquidez: '2' }), '[id=122].liquidez: expected a number, received "2"'],
    ['accounts create, the liquidity of the type', ['accounts', 'create', '--name', 'Nova', '--type', '122'], () => accountTypes({ id: 122, nome: 'Poupança', liquidez: '2' }), '[id=122].liquidez: expected a number, received "2"'],
    ['accounts create, the group of the type', ['accounts', 'create', '--name', 'Nova', '--type', '122'], () => accountTypes({ id: 122, nome: 'Poupança', grupobp: 'x' }), '[id=122].grupobp: expected a number, received "x"'],
    ['categories update, a field it sends back', ['categories', 'update', '10', '--name', 'Nova'], () => categories(category(10, 'X', 'd', { nomeRel: null })), '[id=10].nomeRel: expected text, received null'],
    ['categories delete, the permission it reads', ['categories', 'delete', '10', '--move-to', '40', '--dangerously-skip-confirmation'], () => categories(category(10, 'X', 'd', { permissoes: 'x' }), category(40, 'Y', 'd')), '[id=10].permissoes: expected an object, received "x"'],
    ['tags update, the color it sends back', ['tags', 'update', '501', '--name', 'Nova'], () => api.on('GET /v1/cadastros/tags', offContract([{ ...TAG_WORK, cor: 255 }])), '[id=501].cor: expected text, received 255'],
    ['cards invoice close, the paying account', ['cards', 'invoice', 'close', '-a', '202', '--dangerously-skip-confirmation'], () => accounts({ ...CARD, contada: '201' }), '[id=202].contada: expected a number, received "201"'],
    ['entries create on a card, the next due date', ['entries', 'create', '-a', '202', '-d', 'X', '-v', '10', '-c', '10', '-D', '2026-01-05'], () => accounts({ ...CARD, proximoVencimento: '16/01/2026' }), '[id=202].proximoVencimento: expected a YYYY-MM-DD date, received "16/01/2026"'],
    ['a transfer, the mark of its category', TRANSFER, () => categories({ ...TRANSFER_CATEGORY, tipoL: '15' }), '[id=30].tipoL: expected a number, received "15"'],
    ['a transfer, the accounts its category accepts', [...TRANSFER.with(7, '202'), '-c', '30'], () => categories({ ...TRANSFER_CATEGORY, permissoes: null }), '[id=30].permissoes: expected an object, received null'],
    ['a transfer, the accounts of its goal', [...TRANSFER, '--savings-goal', '8'], () => goal({ contas: [{ conta: '204' }] }), '[id=8].contas[0].conta: expected a number, received "204"'],
    ['entries update to a card, its closing', TO_CARD, () => accounts(CHECKING_ACCOUNT, { ...CARD, fechamento: '8' }), '[id=202].fechamento: expected a number, received "8"'],
    ['entries update to a card, the card of a plastic', TO_CARD, () => plastic({ conta: '202' }), '[id=63].conta: expected a number, received "202"'],
    ['entries update to a card, the status of a plastic', TO_CARD, () => plastic({ status: 1 }), '[id=63].status: expected true/false, received 1'],
    ['entries update to a card, whether a plastic shows', TO_CARD, () => plastic({ permissoes: { visivel: 1 } }), '[id=63].permissoes.visivel: expected true/false, received 1'],
    ['entries update to a card, the type of a plastic', TO_CARD, () => plastic({ tipo: 1 }), '[id=63].tipo: expected text, received 1'],
    ['rules update, the card of its plastic', ['rules', 'update', '71', '--account', '202'], () => {
      api.on('GET /v1/regras', [{ ...CONTRACT_RULE, plastico: 63 }]);
      plastic({ conta: '202' });
    }, '[id=63].conta: expected a number, received "202"'],
    ['rules update, the accounts it names afterwards', ['rules', 'update', '71', '--inactive'], () => accounts({ ...CHECKING_ACCOUNT, nome: 5 }), '[id=201].nome: expected text, received 5'],
  ])('%s', async (_name, args, drift, message) => {
    drift();

    const result = await cli(...args);

    expect(result.stderr).toContain('the command stopped and nothing was saved');
    expect(result.stderr).toContain(message);
    expect({ exitCode: result.exitCode, writes: writes() }).toEqual({ exitCode: 1, writes: [] });
  });
});

describe('a field that does not reach the request does not stop it', () => {
  test('accounts update sends the nulls back, whatever another account holds', async () => {
    api.on('PUT /v1/cadastros/contas/201', CHECKING_ACCOUNT);
    accounts({ ...SAVINGS_ACCOUNT, saldoInicial: 'x' }, { ...CHECKING_ACCOUNT, limite: null, banco: null, centro: '9', permissoes: { ...CHECKING_ACCOUNT.permissoes, lancamento: null } });

    const result = await cli('accounts', 'update', '201', '--inactive');

    expect(result.exitCode).toBe(0);
    expect(mutations(api).map((request) => request.body)).toMatchObject([{ id: 201, limite: null, banco: null, centro: '9', status: false }]);

    accounts({ ...CHECKING_ACCOUNT, limite: '1' });
    expect((await cli('accounts', 'update', '201', '--inactive')).stderr).toContain('[id=201].limite: expected a number, received "1"');
    expect(writes()).toHaveLength(1);
  });

  test('tags update with --color does not need the saved color, and budget set only names the category', async () => {
    api.on('PUT /v1/cadastros/tags/501', TAG_WORK);
    api.on('GET /v1/cadastros/tags', offContract([{ ...TAG_WORK, cor: 255 }]));
    const tag = await cli('tags', 'update', '501', '--color', '00FF00');
    expect(tag.exitCode).toBe(0);
    expect(tag.stderr).toContain('[id=501].cor');

    api.on('POST /v1/metas/orcamento', {});
    api.on('GET /v2/lancamentos/metasorcamento', []);
    categories(category(10, 'Casa Teste', 'd', { nomeRel: 7 }), category(11, 'Casa Teste/Luz Teste', 'd', { pai: 10 }), ...BUDGET_EXTRA_CATEGORIES);
    const budget = await cli('budget', 'set', '--category', '10', '--value', '-100', '--month', '2026-01', '--dangerously-skip-confirmation');
    expect({ exitCode: budget.exitCode, error: budget.exitCode === 0 ? '' : budget.stderr }).toEqual({ exitCode: 0, error: '' });
    expect(budget.stdout).toContain('Casa Teste');
    expect(budget.stderr).toContain('[id=10].nomeRel');
    const child = await cli('budget', 'set', '--category', '11', '--value', '-50', '--month', '2026-01', '--dry-run');
    expect(child.stdout).toContain('Luz Teste');
    expect(child.stdout).not.toContain('Casa Teste/Luz Teste');
    expect(writes()).toEqual(['PUT /v1/cadastros/tags/501', 'POST /v1/metas/orcamento']);
  });
});

test('entries update to a card without closing days takes the invoice after the one due that day, and stops on an unreadable one', async () => {
  api.on('PUT /v1/lancamentos/60', entryAnswer(60));
  const move = () => cli(...TO_CARD, '-D', '2026-01-16');
  expect((await move()).exitCode).toBe(0);
  const [withClosing] = mutations(api);
  accounts(CHECKING_ACCOUNT, { ...CARD, fechamento: undefined });
  expect((await move()).exitCode).toBe(0);
  const [, without] = mutations(api);
  expect([withClosing?.body, without?.body]).toMatchObject([{ dataPrevista: '2026-02-16' }, { dataPrevista: '2026-02-16' }]);

  accounts(CHECKING_ACCOUNT, { ...CARD, fechamento: 'oito' });
  expect((await move()).stderr).toContain('[id=202].fechamento: expected a number, received "oito"');
  expect(writes()).toHaveLength(2);
});

describe('a read after the write', () => {
  test('entries create keeps the occurrence ID when it cannot read the invoice it looks in', async () => {
    api.on('POST /v1/lancamentos', offContract({ ...entryAnswer(60), id: OCCURRENCE }));
    api.on(`GET ${INVOICE}`, () => Response.json({
      ...cardInvoice('2026-01-16', '2026-01-08'),
      lancamentos: writes().length === 0 ? [] : [{ ...CONTRACT_INSTALLMENT, valor: '-10' }],
    }));
    api.on('GET /v1/cartoes/202/fatura/2025-12-16', cardInvoice('2025-12-16', '2025-12-08'));

    const result = await cli('entries', 'create', '-a', '202', '-d', 'X', '-v', '10', '-c', '10', '-D', '2026-01-05', '--json');

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).id).toBe(OCCURRENCE);
    expect(result.stderr).toContain('[id=60].valor: expected a number, received "-10"');
    expect(result.stderr).not.toContain('nothing was saved');
    expect(writes()).toEqual(['POST /v1/lancamentos']);
  });

  test('sync run all says which Connections it already updated when it cannot name their accounts', async () => {
    api.on('GET /v1/integracao/connections', offContract([{ id: 501, status: 'UPDATED', accounts: [] }]));
    api.on('PUT /v1/integracao/connection/update/501', null);
    accounts({ ...CHECKING_ACCOUNT, nome: 5 });

    const result = await cli('sync', 'run', 'all', '--yes');

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('✗ [id=201].nome: expected text, received 5 Already updated: 501.');
    expect(result.stderr).not.toContain('nothing was saved');
    expect(writes()).toEqual(['PUT /v1/integracao/connection/update/501']);
  });
});

test('entries import list stops on the last statement date it starts from', async () => {
  api.on('GET /v2/lancamentos', entriesPage([]));
  accounts({ ...CHECKING_ACCOUNT, dataUltimoExtrato: '10/01/2026' });

  const result = await cli('entries', 'import', 'list', '-a', '201');

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain('[id=201].dataUltimoExtrato: expected a YYYY-MM-DD date, received "10/01/2026"');
});
