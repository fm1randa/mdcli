import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, MANUAL_AUTH, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, SAVINGS_ACCOUNT, TAGS_RESPONSE } from './fixtures.js';
import type { RulesResponse } from '../src/types/index.js';

// #373: rules list reads GET /v1/regras, the web app's "Regras de
// preenchimento", in its real shape (issue #373 dogfooding): IDs for the
// category, accounts, plastic and tags, the keywords in nome. Listed out of
// order: the web shows the expense, income and transfer tabs, then the
// inactive one, each sorted by descricao.
const RULES: RulesResponse = [
  { id: 75, nome: 'assinatura antiga', descricao: 'Assinatura Antiga', tipoLancamento: 'd', status: false, descricaoImportacao: null, categoria: 40, conta: null, tags: [502] },
  { id: 73, nome: 'pix reserva,Reserva', descricao: 'Reserva', tipoLancamento: 't', status: true, descricaoImportacao: 'PIX RESERVA TESTE', categoria: 30, conta: 201, tags: [], contaDestino: 204 },
  { id: 72, nome: 'Salário', descricao: 'Salário', tipoLancamento: 'r', status: true, descricaoImportacao: null, categoria: 20, conta: 201, tags: [] },
  { id: 74, nome: 'padaria teste', descricao: 'Padaria', tipoLancamento: 'd', status: true, descricaoImportacao: 'PADARIA TESTE', categoria: 10, conta: 202, tags: [], plastico: 63 },
  { id: 71, nome: 'mercado teste, supermercado', descricao: 'Mercado', tipoLancamento: 'd', status: true, descricaoImportacao: 'MERCADO TESTE LTDA', categoria: 11, conta: 201, tags: [501] },
];

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/regras', RULES);
  api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [...ACCOUNTS_RESPONSE.items, SAVINGS_ACCOUNT] });
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/cadastros/tags', TAGS_RESPONSE);
  api.on('GET /v1/cadastros/plasticos', [{ id: 63, conta: 202, tipo: 'A', nome: 'Adicional Teste', status: true }]);
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

const EMPTY = {
  destinationAccountId: null,
  destinationAccountName: null,
  plasticId: null,
  plasticName: null,
  tagIds: [],
  tagNames: [],
};

describe('rules list', () => {
  test('--json names the category, accounts, plastic and tags, in the web order', async () => {
    const result = await runCli(['rules', 'list', '--json'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual([
      {
        ...EMPTY, id: 71, description: 'Mercado', keywords: ['mercado teste', 'supermercado'], type: 'expense', active: true,
        importDescription: 'MERCADO TESTE LTDA', categoryId: 11, categoryName: 'Alimentação/Mercado',
        accountId: 201, accountName: 'Conta Teste', tagIds: [501], tagNames: ['Trabalho'],
      },
      {
        ...EMPTY, id: 74, description: 'Padaria', keywords: ['padaria teste'], type: 'expense', active: true,
        importDescription: 'PADARIA TESTE', categoryId: 10, categoryName: 'Alimentação',
        accountId: 202, accountName: 'Cartão Teste', plasticId: 63, plasticName: 'Adicional Teste',
      },
      {
        ...EMPTY, id: 72, description: 'Salário', keywords: [], type: 'income', active: true,
        importDescription: null, categoryId: 20, categoryName: 'Salário', accountId: 201, accountName: 'Conta Teste',
      },
      {
        ...EMPTY, id: 73, description: 'Reserva', keywords: ['pix reserva'], type: 'transfer', active: true,
        importDescription: 'PIX RESERVA TESTE', categoryId: 30, categoryName: 'Transferência',
        accountId: 201, accountName: 'Conta Teste', destinationAccountId: 204, destinationAccountName: 'Poupança Teste',
      },
      {
        ...EMPTY, id: 75, description: 'Assinatura Antiga', keywords: ['assinatura antiga'], type: 'expense', active: false,
        importDescription: null, categoryId: 40, categoryName: 'Outros', accountId: null, accountName: null,
        tagIds: [502], tagNames: ['Pessoal'],
      },
    ]);
  });

  test('the table shows the transfer destination and the card plastic', async () => {
    const result = await runCli(['rules', 'list'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Fill rules (5)');
    expect(result.stdout).toContain('Conta Teste → Poupança Teste');
    expect(result.stdout).toContain('Cartão Teste (Adicional Teste)');
    const ids = [...result.stdout.matchAll(/^│ (\d+) /gm)].map((match) => match[1]);
    expect(ids).toEqual(['71', '74', '72', '73', '75']);
  });

  test('an account the registry no longer has keeps its ID', async () => {
    api.on('GET /v1/regras', [{ ...RULES[2], conta: 999 }]);

    const json = await runCli(['rules', 'list', '--json'], { home, api });
    const table = await runCli(['rules', 'list'], { home, api });

    expect(json.exitCode).toBe(0);
    expect(JSON.parse(json.stdout)[0]).toMatchObject({ accountId: 999, accountName: null });
    expect(table.stdout).toMatch(/│ 999 +│/);
  });
});
