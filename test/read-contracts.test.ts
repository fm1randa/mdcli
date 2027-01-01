import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { SPEND_ROWS } from './budget-fixtures.js';
import { CONTRACT_INSTALLMENT, CONTRACT_RULE, CONTRACT_TRANSFER } from './contract-fixtures.js';
import {
  ACCOUNTS_RESPONSE, cardInvoice, CATEGORIES_RESPONSE, category, CHECKING_ACCOUNT, CREDIT_CARD_ACCOUNT, CURRENCIES_RESPONSE,
  entriesPage, SAVINGS_ACCOUNT, SAVINGS_GOALS, TAG_WORK,
} from './fixtures.js';
import { GOAL_MOVEMENTS } from './goals-fixtures.js';
import { createHome, MANUAL_AUTH, offContract, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';

// #550: every list endpoint has a contract. A field a list finds, filters or adds up by stops the
// command when it comes in another format; one it only shows is unknown, with a warning on stderr.
const INVOICE = '/v1/cartoes/202/fatura/2026-01-16';
const FUTURE = '/v1/cartoes/202/parcelasFuturas';
const CARD = { ...CREDIT_CARD_ACCOUNT, limite: 1000, contada: 201, fechamento: 8, banco: CHECKING_ACCOUNT.banco };

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [CHECKING_ACCOUNT, CARD, SAVINGS_ACCOUNT] });
  api.on('GET /v1/cadastros/contas/moedas', CURRENCIES_RESPONSE);
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/cadastros/tags', [TAG_WORK]);
  api.on('GET /v1/metas/economia', SAVINGS_GOALS);
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

const cli = (...args: string[]) => runCli(args, { home, api });
const accounts = (...items: unknown[]) => api.on('GET /v1/cadastros/contas', offContract({ ...ACCOUNTS_RESPONSE, items }));
const statement = (...list: unknown[]) => api.on('GET /v2/lancamentos', offContract({ ...entriesPage([]), list, meta: undefined }));

async function shown(...args: string[]): Promise<{ rows: Record<string, unknown>[]; stderr: string }> {
  const result = await cli(...args, '--json');
  expect({ exitCode: result.exitCode, stderr: result.exitCode === 0 ? '' : result.stderr }).toEqual({ exitCode: 0, stderr: '' });
  return { rows: JSON.parse(result.stdout), stderr: result.stderr };
}

describe('a shown field in another format is unknown, with one warning', () => {
  test('cards list', async () => {
    accounts({ ...CARD, banco: 'x', limite: '1000', proximoVencimento: 20260116, proximoFechamento: 8, fechamento: '8', contada: 'x' });

    const { rows, stderr } = await shown('cards', 'list');
    const table = await cli('cards', 'list');

    expect(rows).toEqual([{
      id: 202, name: 'Cartão Teste', type: 'CARTAOCREDITO', bank: 'unknown', active: true, closed: false, limit: 'unknown', dueDay: 'unknown',
      nextDueDate: 'unknown', nextClosingDate: 'unknown', closingDaysBeforeDue: 'unknown', paymentAccountId: 'unknown',
    }]);
    expect(stderr).toContain('GET /v1/cadastros/contas');
    expect(stderr).toContain('[id=202].limite: expected a number, received "1000"');
    expect(table.stdout.match(/Unknown/g)).toHaveLength(3);
  });

  test('cards list, when the due date is text but no date', async () => {
    accounts({ ...CARD, proximoVencimento: '16/01/2026' });
    const { rows, stderr } = await shown('cards', 'list');
    expect(rows).toMatchObject([{ nextDueDate: 'unknown', dueDay: 'unknown', limit: 1000 }]);
    expect(stderr).toContain('[id=202].proximoVencimento: expected a YYYY-MM-DD date, received "16/01/2026"');

    accounts({ ...CARD, proximoVencimento: null });
    const none = await shown('cards', 'list');
    expect(none.rows).toMatchObject([{ nextDueDate: null, dueDay: null }]);
    expect(none.stderr).toBe('');
  });

  test('accounts list warns once per field, naming the first account', async () => {
    api.on('GET /v2/lancamentos', { sum: [{ conta: 201, projetado: 10, confirmado: 20 }] });
    accounts({ ...CHECKING_ACCOUNT, banco: [], saldoUltimoExtrato: '250', dataUltimoExtrato: '10/01' }, { ...SAVINGS_ACCOUNT, saldoUltimoExtrato: '0' });

    const { rows, stderr } = await shown('accounts', 'list');
    const table = await cli('accounts', 'list');

    expect(rows[0]).toMatchObject({ id: 201, bank: 'unknown', bankBalance: 'unknown', bankBalanceDate: 'unknown' });
    expect(rows[1]).toMatchObject({ id: 204, bankBalance: 'unknown', bankBalanceDate: '2026-01-10' });
    expect(stderr).toContain('[id=201].saldoUltimoExtrato');
    expect(stderr).not.toContain('[id=204]');
    expect(stderr.match(/unexpected format/g)).toHaveLength(1);
    expect(table.stdout).toContain('Unknown');

    accounts({ ...CHECKING_ACCOUNT, dataUltimoExtrato: '10/01' });
    expect((await cli('accounts', 'list')).stdout).toContain('(Unknown)');
  });

  test('categories list and tags list', async () => {
    api.on('GET /v1/cadastros/categorias', offContract({ ...CATEGORIES_RESPONSE, items: [category(10, 'Alimentação', 'd', { sistema: 'n' })] }));
    api.on('GET /v1/cadastros/tags', offContract([{ ...TAG_WORK, cor: 255 }]));

    const categories = await shown('categories', 'list');
    const tags = await shown('tags', 'list');

    expect(categories.rows).toMatchObject([{ id: 10, type: 'expense', system: 'unknown' }]);
    expect(categories.stderr).toContain('[id=10].sistema: expected true/false, received "n"');
    expect(tags.rows).toMatchObject([{ id: 501, color: 'unknown' }]);
    expect(tags.stderr).toContain('[id=501].cor: expected text, received 255');
    expect((await cli('categories', 'list')).stdout).toContain('Unknown');
    expect((await cli('tags', 'list')).stdout).toContain('Unknown');
  });

  test('cards future', async () => {
    api.on(`GET ${FUTURE}`, offContract([{ id: 1, descricao: 5, valor: -10, data: '16/02', parcela: 2, categoria: 'x' }]));

    const { rows, stderr } = await shown('cards', 'future', '-a', '202');
    const table = await cli('cards', 'future', '-a', '202');

    expect(rows).toEqual([{ id: 1, description: 'unknown', date: 'unknown', value: -10, installment: 'unknown', remaining: 'unknown', categoryId: 'unknown' }]);
    expect(stderr).toContain(`GET ${FUTURE}`);
    expect(table.stdout.match(/Unknown/g)).toHaveLength(4);
  });

  test('cards invoice --summary', async () => {
    const summary = { totalFatura: '300', pagamentosConf: null, disponivel: 'x', vencimento: '16/01' };
    api.on(`GET ${INVOICE}`, offContract({ ...cardInvoice('2026-01-16', '', -300), fechamento: null, id: 'x', resumo: summary }));

    const result = await cli('cards', 'invoice', '-a', '202', '--summary', '--json');
    const table = await cli('cards', 'invoice', '-a', '202', '--summary');

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).invoice).toMatchObject({
      id: 'unknown', closed: 'unknown', total: 'unknown', dueDate: 'unknown', available: 'unknown', paid: null, expenses: null, income: null, closingDate: null, limit: 1000,
    });
    expect(result.stderr).toContain('resumo.totalFatura: expected a number, received "300"');
    expect(result.stderr).not.toContain('pagamentosConf');
    expect(table.stdout).toMatch(/Total: Unknown/);
  });

  test('entries list, in --json, --csv and the table', async () => {
    statement({ ...CONTRACT_INSTALLMENT, status: 'arquivado', agendaId: '9', dataEfetiva: 1, metaEconomia: 'x', ndocumento: 3 }, { ...CONTRACT_TRANSFER, contaT: 'x', metaEconomiaOrigem: 999 });

    const { rows, stderr } = await shown('entries', 'list', '-a', '201');
    const csv = await cli('entries', 'list', '-a', '201', '--csv');
    const table = await cli('entries', 'list', '-a', '201');

    expect(rows[0]).toMatchObject({
      id: 60, value: -250, status: 'unknown', seriesId: 'unknown', effectiveDate: 'unknown', savingsGoalId: 'unknown', savingsGoalName: 'unknown', documentNumber: 'unknown',
    });
    expect(rows[1]).toMatchObject({ id: 50, transferAccountId: 'unknown', savingsGoalId: 999, savingsGoalName: null });
    expect(stderr).toContain('[id=60].status');
    const [, first, second] = csv.stdout.trim().split('\n');
    expect(first).toContain('unknown');
    expect(second).toContain('unknown');
    expect(table.exitCode).toBe(0);
    expect(table.stdout).toContain('Unknown');
    expect(table.stdout).toMatch(/│ 999 +│/);
  });

  test('a currency symbol shows as the one of a currency the list lacks', async () => {
    api.on('GET /v1/cadastros/contas/moedas', offContract([{ id: 2, nome: 'Dólar', simbolo: 9 }]));
    accounts({ ...CARD, moeda: 2 });
    const drifted = await cli('cards', 'list');
    api.on('GET /v1/cadastros/contas/moedas', []);
    const unlisted = await cli('cards', 'list');

    expect(drifted.exitCode).toBe(0);
    expect(drifted.stderr).toContain('[id=2].simbolo: expected text, received 9');
    expect(drifted.stdout).toBe(unlisted.stdout);
  });
});

describe('a field the command decides by stops it', () => {
  const card = { ...CARD };
  const goal = { ...SAVINGS_GOALS[0] };

  test.each<[string, string[], () => void, string]>([
    ['account status', ['accounts', 'list'], () => accounts({ ...CHECKING_ACCOUNT, status: 1 }), '[id=201].status: expected true/false, received 1'],
    ['account without an id', ['cards', 'list'], () => accounts(CHECKING_ACCOUNT, { ...card, id: '202' }), '[1].id: expected a number, received "202"'],
    ['account types', ['accounts', 'types'], () => api.on('GET /v1/cadastros/contas', offContract({ items: [], meta: { tipos: [{ id: 1, nome: null }] } })), '[id=1].nome: expected text, received null'],
    ['category type', ['categories', 'list'], () => api.on('GET /v1/cadastros/categorias', offContract({ items: [category(10, 'X', 'd', { tipo: 'z' })] })), '[id=10].tipo: expected one of: d, r, t, received "z"'],
    ['tag name', ['tags', 'list'], () => api.on('GET /v1/cadastros/tags', offContract([{ ...TAG_WORK, nome: 5 }])), '[id=501].nome: expected text, received 5'],
    ['entry value', ['entries', 'list', '-a', '201'], () => statement({ ...CONTRACT_INSTALLMENT, valor: '-250' }), '[id=60].valor: expected a number, received "-250"'],
    ['entry value of a sum', ['entries', 'summary', '-a', '201'], () => statement({ ...CONTRACT_INSTALLMENT, valor: '-250' }), '[id=60].valor: expected a number, received "-250"'],
    ['entries total', ['entries', 'list', '-a', '201'], () => api.on('GET /v2/lancamentos', offContract({ list: [], meta: { total: '3' } })), 'meta.total: expected a number, received "3"'],
    ['installment value', ['cards', 'future', '-a', '202'], () => api.on(`GET ${FUTURE}`, offContract([{ id: 1, descricao: 'X', valor: '1', data: '2026-02-16', parcela: '1/2' }])), '[id=1].valor: expected a number, received "1"'],
    ['invoice item', ['cards', 'invoice', '-a', '202'], () => api.on(`GET ${INVOICE}`, offContract({ ...cardInvoice('2026-01-16', '2026-01-08'), lancamentos: [{ ...CONTRACT_INSTALLMENT, data: 'x' }] })), '[id=60].data: expected a YYYY-MM-DD date, received "x"'],
    ['card due date', ['cards', 'invoice', '-a', '202'], () => accounts({ ...card, proximoVencimento: '16/01/2026' }), '[id=202].proximoVencimento: expected a YYYY-MM-DD date, received "16/01/2026"'],
    ['goal figure', ['goals', 'list'], () => api.on('GET /v1/metas/economia', offContract([{ ...goal, valor: '12000' }])), '[id=7].valor: expected a number, received "12000"'],
    ['goal status', ['goals', 'list'], () => api.on('GET /v1/metas/economia', offContract([{ ...goal, status: 'sim' }])), '[id=7].status: expected true/false, received "sim"'],
    ['budget figure', ['budget', '--month', '2026-01'], () => api.on('GET /v2/lancamentos/metasorcamento', offContract([{ ...SPEND_ROWS[1], confirmado: '-80' }])), '[tipo=d, categoria=10].confirmado: expected a number, received "-80"'],
    ['general budget figure', ['budget', '--month', '2026-01'], () => api.on('GET /v2/lancamentos/metasorcamento', offContract([{ ...SPEND_ROWS[0], projetado: null }])), '[tipo=d, categoria=-].projetado: expected a number, received null'],
  ])('%s', async (_name, args, drift, message) => {
    drift();

    const result = await cli(...args, '--json');

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(JSON.parse(result.stderr).error).toContain(message);
  });

  test('a goal statement: its entries and the balance it starts from', async () => {
    const movements = GOAL_MOVEMENTS[7] ?? [];
    api.on('GET /v1/metas/economia/7/lancamentos', movements);
    api.on('GET /v1/metas/economia/7/saldo', offContract('1000'));
    const balance = await cli('goals', 'show', '7');
    expect(balance.exitCode).toBe(1);
    expect(balance.stderr).toContain('GET /v1/metas/economia/7/saldo');
    expect(balance.stderr).toContain('saldo: expected a number, received "1000"');

    api.on('GET /v1/metas/economia/7/saldo', 1000);
    api.on('GET /v1/metas/economia/7/lancamentos', offContract([{ ...movements[0], status: 'x' }]));
    const table = await cli('goals', 'show', '7');
    expect(table.exitCode).toBe(0);
    expect(table.stdout).toContain('Unknown');
  });

  test('a registry that is no list is an error, not an empty one', async () => {
    api.on('GET /v1/cadastros/contas', offContract([]));
    api.on('GET /v1/cadastros/categorias', offContract({ items: {} }));
    api.on('GET /v1/cadastros/tags', offContract([7]));

    const results = await Promise.all([cli('accounts', 'list'), cli('categories', 'list'), cli('tags', 'list')]);

    expect(results.map((result) => result.exitCode)).toEqual([1, 1, 1]);
    expect(results.map((result) => /unexpected shape \((.*)\)/.exec(result.stderr)?.[1])).toEqual([
      'GET /v1/cadastros/contas', 'GET /v1/cadastros/categorias', 'GET /v1/cadastros/tags',
    ]);
  });
});

test('--status stops on an invoice item whose status it cannot read, and without it the item is listed', async () => {
  const drift = (status: string) => api.on(`GET ${INVOICE}`, offContract({ ...cardInvoice('2026-01-16', '2026-01-08'), lancamentos: [{ ...CONTRACT_INSTALLMENT, conta: 202, dataPrevista: '2026-01-16', status }] }));
  const ARGS = ['entries', 'list', '-a', '202', '-f', '2026-01-10', '-t', '2026-01-20', '--json'];
  statement();
  drift('confirmado');
  expect(JSON.parse((await cli(...ARGS, '--status', 'pending')).stdout)).toEqual([]);

  drift('arquivado');
  const listed = await cli(...ARGS);
  const filtered = await cli(...ARGS, '--status', 'pending');

  expect(JSON.parse(listed.stdout)).toMatchObject([{ id: 60, status: 'unknown' }]);
  expect(filtered.exitCode).toBe(1);
  expect(filtered.stdout).toBe('');
  expect(filtered.stderr).toContain('[id=60].status: expected one of');
});

test('null in an optional field is an absence: no warning, and the list is the same', async () => {
  const bare = { ...CONTRACT_INSTALLMENT, observacoes: undefined, tags: undefined, contaT: undefined };
  accounts(CHECKING_ACCOUNT, { ...CARD, banco: undefined, limite: undefined, contada: undefined });
  statement(bare);
  const absent = [await shown('cards', 'list'), await shown('entries', 'list', '-a', '201')];

  accounts(CHECKING_ACCOUNT, { ...CARD, banco: null, limite: null, contada: null });
  statement({ ...bare, observacoes: null, tags: null, contaT: null });
  const nulls = [await shown('cards', 'list'), await shown('entries', 'list', '-a', '201')];

  expect(nulls).toEqual(absent);
  api.on('GET /v1/cadastros/categorias', offContract({ items: [category(10, 'Casa', 'd', { pai: null, tipoL: null, permissoes: { ...CHECKING_ACCOUNT.permissoes, lancamento: null } })] }));
  expect((await cli('categories', 'list')).stderr).toBe('');
  expect(nulls.map(({ stderr }) => stderr)).toEqual(['', '']);

  // The same field in another format is not an absence.
  statement({ ...bare, tags: '501' });
  expect((await cli('entries', 'list', '-a', '201')).stderr).toContain('[id=60].tags: expected a list, received "501"');
});

test('the budget ignores the figures of a row without a goal', async () => {
  const row = { ...SPEND_ROWS[1] };
  api.on('GET /v2/lancamentos/metasorcamento', offContract([row, { ...row, categoria: 40, meta: 0, confirmado: 'x' }]));
  const report = await cli('budget', '--month', '2026-01', '--json');
  expect(report.exitCode).toBe(0);

  // Its place is read before the goal says whether the report shows it.
  api.on('GET /v2/lancamentos/metasorcamento', offContract([row, { ...row, categoria: '40', meta: 0 }]));
  expect((await cli('budget', '--month', '2026-01')).stderr).toContain('[1].categoria: expected a number, received "40"');
});

test('the budget names a category by its whole name when nomeRel is unknown', async () => {
  api.on('GET /v1/cadastros/categorias', offContract({ items: [category(10, 'Casa', 'd'), category(11, 'Casa/Luz', 'd', { pai: 10, nomeRel: 1 }), category(14, 'Casa/Gás', 'd', { pai: 10 })] }));
  api.on('GET /v2/lancamentos/metasorcamento', SPEND_ROWS.slice(0, 4));

  const result = await cli('budget', '--month', '2026-01', '--json');

  expect(result.stdout).toContain('"Casa/Luz"');
  expect(result.stdout).toContain('"Gás"');
  expect(result.stderr).toContain('[id=11].nomeRel');
});

test('rules list still works with the registries a rule names', async () => {
  api.on('GET /v1/regras', [CONTRACT_RULE]);
  accounts({ ...CHECKING_ACCOUNT, limite: 'x' });

  const { rows, stderr } = await shown('rules', 'list');

  expect(rows).toMatchObject([{ id: 71, accountName: 'Conta Teste' }]);
  expect(stderr).toContain('[id=201].limite');
});

describe('entries list with the invoice of a card', () => {
  const ARGS = ['entries', 'list', '-a', '201,202', '-f', '2026-01-10', '-t', '2026-01-25'];
  const purchase = { id: 78, descricao: 'Livro', valor: -40, data: '2026-01-05' };
  const invoice = (lancamentos: unknown) => api.on(`GET ${INVOICE}`, offContract({ ...cardInvoice('2026-01-16', '2026-01-08'), lancamentos }));

  test('an invoice with no list of items adds nothing', async () => {
    statement({ ...CONTRACT_INSTALLMENT, id: 60 });
    invoice(null);
    expect((await shown(...ARGS)).rows.map((row) => row.id)).toEqual([60]);
    invoice([purchase]);
    expect((await shown(...ARGS)).rows.map((row) => row.id).sort()).toEqual([60, 78]);
  });

  test('orders by the planned date, and by the date of an entry that has none', async () => {
    statement(
      { ...CONTRACT_INSTALLMENT, id: 61, data: '2026-01-20', dataPrevista: null },
      { ...CONTRACT_INSTALLMENT, id: 62, data: '2026-01-24', dataPrevista: '2026-01-12' },
    );
    invoice([purchase]);
    // The purchase counts on the due date of its invoice, 2026-01-16.
    expect((await shown(...ARGS)).rows.map((row) => row.id)).toEqual([62, 78, 61]);
  });
});
