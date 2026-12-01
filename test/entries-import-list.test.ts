import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE } from './fixtures.js';
import { CONNECTIONS, SINCE } from './import-harness.js';

// Fictional ids. 201 is Conta Teste and 202 is Cartão Teste in the account fixture.
// connection account 301 is not the Meu Dinheiro account id.

const LONE = 'bbbbbbbb-1111-4000-8000-000000000001';
const SHARED_A = 'aaaaaaaa-1111-4000-8000-000000000001';
const SHARED_B = 'aaaaaaaa-2222-4000-8000-000000000002';
const CASE_A = 'CCCCCCCC-1111-4000-8000-000000000001';
const CASE_B = 'cccccccc-2222-4000-8000-000000000002';
const FULL_A = 'abcdef12-1111-4000-8000-00000000000a';
const FULL_B = 'abcdef12-1111-4000-8000-00000000000b';
const MISSING = 'dddddddd-1111-4000-8000-000000000001';

const STATEMENT = {
  inicio: '2026-10-02',
  fim: '2026-10-18',
  saldo: 42.5,
  lancamentos: [
    {
      integrationId: LONE,
      descricao: 'Padaria Ficticia',
      valor: -12.34,
      data: '2026-10-07',
      moeda: 1,
      nomePlastico: 'Ficticio',
      status: 'conciliado',
      _ca: { d: 'Descricao Sugerida', c: { d: { categoria: { v: '10' } } } },
    },
    { integrationId: SHARED_A, descricao: 'Credito Ficticio', valor: 8.5, data: '2026-10-08', moeda: 1 },
    { integrationId: SHARED_B, descricao: 'Taxi Ficticio', valor: -1, data: '2026-10-09', moeda: 1 },
    { integrationId: CASE_A, descricao: 'Cafe Ficticio', valor: -2, data: '2026-10-10', moeda: 1 },
    { integrationId: CASE_B, descricao: 'Lanche Ficticio', valor: -3, data: '2026-10-11', moeda: 1 },
    { integrationId: FULL_A, descricao: 'Onibus Ficticio', valor: -4, data: '2026-10-12', moeda: 1 },
    { integrationId: FULL_B, descricao: 'Metro Ficticio', valor: -5, data: '2026-10-13', moeda: 1 },
    { integrationId: MISSING, data: '2026-10-14', moeda: 1 },
  ],
};

function tx(
  integrationId: string,
  id: string,
  date: string,
  value: number | null,
  description: string | null,
) {
  return {
    id,
    integrationId,
    date,
    value,
    bankDescription: description,
    description,
    suggestedDescription: null,
    suggestedTagIds: [],
    suggestedCategory: null,
    category: null,
    duplicateOf: null,
    entry: null,
    transferAccount: null,
    alreadyConciliated: false,
    candidates: [],
    action: 'import',
  };
}

// Literals from the statement above, not from the production date helper.
// 2026-10-02 minus 2 days is 2026-09-30. 2026-10-18 plus 2 days is 2026-10-20.
const LIST_JSON = {
  account: { id: 201, name: 'Conta Teste' },
  connection: { id: 501, connectionAccount: 301 },
  source: 'statement',
  since: SINCE,
  statement: { start: '2026-10-02', end: '2026-10-18', balance: 42.5 },
  search: { from: '2026-09-30', to: '2026-10-20' },
  ai: 'unused',
  transactions: [
    {
      ...tx(LONE, 'bbbbbbbb', '2026-10-07', -12.34, 'Padaria Ficticia'),
      description: 'Descricao Sugerida',
      suggestedDescription: 'Descricao Sugerida',
      suggestedCategory: { id: 10, name: 'Alimentação', source: 'rule' },
      category: '10',
    },
    tx(SHARED_A, 'aaaaaaaa-1', '2026-10-08', 8.5, 'Credito Ficticio'),
    tx(SHARED_B, 'aaaaaaaa-2', '2026-10-09', -1, 'Taxi Ficticio'),
    tx(CASE_A, 'CCCCCCCC-1', '2026-10-10', -2, 'Cafe Ficticio'),
    tx(CASE_B, 'cccccccc-2', '2026-10-11', -3, 'Lanche Ficticio'),
    tx(FULL_A, FULL_A, '2026-10-12', -4, 'Onibus Ficticio'),
    tx(FULL_B, FULL_B, '2026-10-13', -5, 'Metro Ficticio'),
    tx(MISSING, 'dddddddd', '2026-10-14', null, null),
  ],
};

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/integracao/connections', CONNECTIONS);
  api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
  api.on('GET /v1/integracao/account/301/transactions', STATEMENT);
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/lancamentos/duplicidade', {});
  api.on('GET /v2/lancamentos', { list: [], meta: { total: 0, page: 1, pageSize: 500 } });
  home = createHome({
    ...MANUAL_AUTH,
    aliases: { accounts: [{ id: 201, name: 'conta' }], categories: [], tags: [] },
  });
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

function cli(args: string[]) {
  return runCli(args, { home, api });
}

const READS = [
  'GET /v1/cadastros/categorias',
  'GET /v1/cadastros/contas',
  // The import settings (linking mode, rules, AI) come from the session state, as in the web.
  'GET /v1/frontend/sessao',
  'GET /v1/integracao/account/301/transactions',
  'GET /v1/integracao/connections',
  'GET /v1/lancamentos/duplicidade',
  'GET /v2/lancamentos',
];

describe('entries import list', () => {
  test('prints the statement as JSON and only reads connections, accounts, the session, transactions, categories, duplicates, and candidates', async () => {
    const result = await cli(['entries', 'import', 'list', '-a', '201', '--since', SINCE, '--json']);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.trimStart().startsWith('{')).toBe(true);
    expect(result.stdout).not.toContain('│');
    expect(result.stdout).not.toContain('Prefix');
    expect(JSON.parse(result.stdout)).toEqual(LIST_JSON);
    expect(api.requests.map((r) => `${r.method} ${r.path}`).sort()).toEqual(READS);
    const call = api.requests.find((r) => r.path.endsWith('/transactions'));
    expect(call?.query.get('start')).toBe(SINCE);
    expect([...(call?.query.keys() ?? [])]).toEqual(['start']);
    const duplicates = api.requests.find((r) => r.path === '/v1/lancamentos/duplicidade');
    expect(duplicates?.query.get('inicio')).toBe('2026-10-07');
    expect(duplicates?.query.get('fim')).toBe('2026-10-14');
    expect(duplicates?.query.get('conta')).toBe('201');
    const candidates = api.requests.find((r) => r.path === '/v2/lancamentos');
    expect(candidates?.method).toBe('GET');
    expect(candidates?.query.get('finalidade')).toBe('3');
    expect(candidates?.query.get('inicio')).toBe('2026-09-30');
    expect(candidates?.query.get('fim')).toBe('2026-10-20');
    expect(JSON.parse(candidates?.query.get('contas') ?? 'null')).toEqual({ ids: [201] });
    expect(JSON.parse(candidates?.query.get('list') ?? 'null')).toEqual({ page: 1, pageSize: 500 });
    expect(mutations(api)).toHaveLength(0);
  });

  test('prints prefix, date, signed value, bank description, suggestion, and the default action', async () => {
    const result = await cli(['entries', 'import', 'list', '-a', '201', '--since', SINCE]);
    const stdout = result.stdout.replace(/\u00a0/g, ' ');

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
    expect(stdout).toContain('Prefix');
    expect(stdout).toContain('Date');
    expect(stdout).toContain('Value');
    expect(stdout).toContain('Description');
    expect(stdout).toContain('Action');
    expect(stdout).toContain('Padaria Ficticia');
    expect(stdout).toContain('2026-10-07');
    expect(stdout).toContain('-R$ 12,34');
    expect(stdout).toContain('R$ 8,50');
    expect(stdout).toContain('needs-category');
    expect(stdout).toContain('import');
    expect(stdout).toContain('Category');
    expect(stdout).toContain('Suggested description');
    expect(stdout).toContain('Tags');
    expect(stdout).toContain('Duplicate');
    expect(stdout).toContain('Candidates');
    expect(stdout).toContain('Alimentação');
    expect(stdout).toContain('Descricao Sugerida');
    expect(stdout).toContain(`since ${SINCE}`);
    expect(stdout).toContain('aaaaaaaa-1');
    expect(stdout).toContain('aaaaaaaa-2');
    expect(stdout).toContain('CCCCCCCC-1');
    expect(stdout).toContain(FULL_A);
    expect(stdout).not.toContain(LONE);
    expect(stdout).not.toContain(SHARED_A);
    expect(stdout).not.toContain('Status');
    expect(stdout).not.toContain('Reconciled');
    expect(stdout).not.toContain('"transactions"');
    expect(mutations(api)).toHaveLength(0);
  });

  test('resolves an alias and an exact account name to the same connection account', async () => {
    const alias = await cli(['entries', 'import', 'list', '-a', 'conta', '--since', SINCE, '--json']);
    expect(alias.exitCode).toBe(0);
    expect(JSON.parse(alias.stdout).account).toEqual({ id: 201, name: 'Conta Teste' });

    const named = await cli(['entries', 'import', 'list', '-a', 'Conta Teste', '--since', SINCE, '--json']);
    expect(named.exitCode).toBe(0);
    expect(JSON.parse(named.stdout).account).toEqual({ id: 201, name: 'Conta Teste' });
    const transactionPaths = api.requests.filter((r) => r.path.includes('/transactions')).map((r) => r.path);
    expect(transactionPaths).toEqual([
      '/v1/integracao/account/301/transactions',
      '/v1/integracao/account/301/transactions',
    ]);
    expect(mutations(api)).toHaveLength(0);
  });

  test('uses conta as the account id and accounts[].id as the connection account', async () => {
    api.on('GET /v1/integracao/connections', [
      { id: 501, accounts: [{ id: 201, type: 'CONTA CORRENTE', conta: 202 }] },
    ]);
    api.on('GET /v1/integracao/account/201/transactions', STATEMENT);
    api.on('GET /v1/cartoes/202/fatura/2026-01-16', {
      lancamentos: [],
      vencimento: '2026-01-16',
      fechamento: '2026-01-08',
      valor: 0,
    });

    const linked = await cli(['entries', 'import', 'list', '-a', '202', '--since', SINCE, '--json']);
    expect(linked.exitCode).toBe(0);
    expect(JSON.parse(linked.stdout).account).toEqual({ id: 202, name: 'Cartão Teste' });
    expect(JSON.parse(linked.stdout).connection).toEqual({ id: 501, connectionAccount: 201 });
    expect(api.requests.filter((r) => r.path.includes('/transactions')).map((r) => r.path)).toEqual([
      '/v1/integracao/account/201/transactions',
    ]);
    const duplicates = api.requests.find((r) => r.path === '/v1/lancamentos/duplicidade');
    expect(duplicates?.query.get('conta')).toBe('202');
    expect(api.requests.some((r) => r.path === '/v1/cartoes/202/fatura/2026-01-16')).toBe(true);
    expect(api.requests.some((r) => r.path === '/v2/lancamentos')).toBe(false);
    expect(api.requests.some((r) => r.path.includes('primeiraFatura'))).toBe(false);

    api.requests.length = 0;
    const notTheConnectionAccount = await cli([
      'entries', 'import', 'list', '-a', '201', '--since', SINCE, '--json',
    ]);
    expect(notTheConnectionAccount.exitCode).toBe(1);
    expect(notTheConnectionAccount.stdout).toBe('');
    expect(JSON.parse(notTheConnectionAccount.stderr)).toEqual({
      error: 'Account 201 is not linked to any connection.',
    });
    expect(api.requests.some((r) => r.path.includes('/transactions'))).toBe(false);
    expect(mutations(api)).toHaveLength(0);
  });

  test('a duplicated connection row is still one link', async () => {
    api.on('GET /v1/integracao/connections', [
      { id: 501, accounts: [{ id: 301, conta: 201 }] },
      { id: 501, accounts: [{ id: 301, conta: 201 }] },
    ]);

    const result = await cli(['entries', 'import', 'list', '-a', '201', '--since', SINCE, '--json']);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).connection).toEqual({ id: 501, connectionAccount: 301 });
    expect(api.requests.filter((r) => r.path.includes('/transactions'))).toHaveLength(1);
  });
});
