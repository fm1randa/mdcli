import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, SAVINGS_ACCOUNT, TAGS_RESPONSE } from './fixtures.js';
import type { Account, RulesResponse } from '../src/types/index.js';

// #450: rules update sends PUT /v1/regras/{id} with the whole rule, as the web
// does (captured in the issue): the rule as GET /v1/regras lists it, with the
// flags merged in. Fields the CLI does not model (centro here) ride along.
const RULES: RulesResponse = [
  { id: 71, nome: 'mercado teste, supermercado', descricao: 'Mercado', tipoLancamento: 'd', status: true, descricaoImportacao: true, categoria: 11, conta: 201, tags: [501] },
  { id: 74, nome: 'padaria teste', descricao: 'Padaria', tipoLancamento: 'd', status: true, descricaoImportacao: false, categoria: 10, conta: 202, tags: [], plastico: 63 },
];
const WITH_CENTER = [{ ...RULES[0], centro: 9 }, RULES[1]];
const INACTIVE_ACCOUNT: Account = { ...SAVINGS_ACCOUNT, id: 206, nome: 'Conta Inativa Teste', status: false };

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/regras', WITH_CENTER);
  // The CLI reports the rule it sent, not the answer.
  api.on('PUT /v1/regras/71', RULES[0]);
  api.on('PUT /v1/regras/74', RULES[1]);
  api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [...ACCOUNTS_RESPONSE.items, SAVINGS_ACCOUNT, INACTIVE_ACCOUNT] });
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/cadastros/tags', TAGS_RESPONSE);
  api.on('GET /v1/cadastros/plasticos', [{ id: 63, conta: 202, tipo: 'A', nome: 'Adicional Teste', status: true }]);
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

describe('rules update', () => {
  test('--account sends the whole rule with the new account, unknown fields kept', async () => {
    const result = await runCli(['rules', 'update', '71', '--account', 'Poupança Teste', '--json'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(mutations(api).map((r) => [r.method, r.path, r.body])).toEqual([[
      'PUT', '/v1/regras/71',
      { id: 71, nome: 'mercado teste, supermercado', descricao: 'Mercado', tipoLancamento: 'd', status: true, descricaoImportacao: true, categoria: 11, conta: 204, tags: [501], centro: 9 },
    ]]);
    expect(JSON.parse(result.stdout)).toMatchObject({ id: 71, accountId: 204, accountName: 'Poupança Teste', importDescription: true });
  });

  test('--inactive and --active only flip status', async () => {
    const off = await runCli(['rules', 'update', '71', '--inactive'], { home, api });
    const on = await runCli(['rules', 'update', '74', '--active'], { home, api });

    expect(off.exitCode).toBe(0);
    expect(off.stdout).toContain('Fill rule "Mercado" (71) updated.');
    expect(on.exitCode).toBe(0);
    expect(mutations(api).map((r) => r.body)).toEqual([
      { id: 71, nome: 'mercado teste, supermercado', descricao: 'Mercado', tipoLancamento: 'd', status: false, descricaoImportacao: true, categoria: 11, conta: 201, tags: [501], centro: 9 },
      { id: 74, nome: 'padaria teste', descricao: 'Padaria', tipoLancamento: 'd', status: true, descricaoImportacao: false, categoria: 10, conta: 202, tags: [], plastico: 63 },
    ]);
  });

  test('moving a card rule off its card drops the plastic, as the web form does', async () => {
    const moved = await runCli(['rules', 'update', '74', '--account', '201'], { home, api });
    const same = await runCli(['rules', 'update', '74', '--account', 'Cartão Teste'], { home, api });

    expect(moved.exitCode).toBe(0);
    expect(same.exitCode).toBe(0);
    expect(mutations(api).map((r) => r.body)).toEqual([
      { id: 74, nome: 'padaria teste', descricao: 'Padaria', tipoLancamento: 'd', status: true, descricaoImportacao: false, categoria: 10, conta: 201, tags: [], plastico: null },
      { id: 74, nome: 'padaria teste', descricao: 'Padaria', tipoLancamento: 'd', status: true, descricaoImportacao: false, categoria: 10, conta: 202, tags: [], plastico: 63 },
    ]);
  });

  test('--keyword replaces the keywords, joined by a comma', async () => {
    const result = await runCli(['rules', 'update', '71', '--keyword', 'mercado novo', '-k', ' atacado '], { home, api });

    expect(result.exitCode).toBe(0);
    expect(mutations(api).map((r) => r.body)).toEqual([
      { id: 71, nome: 'mercado novo,atacado', descricao: 'Mercado', tipoLancamento: 'd', status: true, descricaoImportacao: true, categoria: 11, conta: 201, tags: [501], centro: 9 },
    ]);
  });

  // JAR-037: the web saves a keyword equal to the description and hides it from the list.
  test('a keyword equal to the description is saved, with a warning on stderr that the list hides it', async () => {
    const result = await runCli(['rules', 'update', '71', '-k', 'Mercado', '-k', 'atacado'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(mutations(api).map((r) => r.body)).toMatchObject([{ id: 71, nome: 'Mercado,atacado' }]);
    expect(result.stderr).toContain('The keyword "Mercado" is the same as the rule description');
    expect(result.stdout).toContain('Keywords: atacado');
  });

  test('--json keeps the hidden keyword warning out of the document', async () => {
    const result = await runCli(['rules', 'update', '71', '-k', 'Mercado', '--json'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(mutations(api).map((r) => r.body)).toMatchObject([{ id: 71, nome: 'Mercado' }]);
    expect(JSON.parse(result.stdout)).toMatchObject({ id: 71, description: 'Mercado', keywords: [] });
    expect(result.stdout).not.toContain('same as the rule description');
    expect(result.stderr).toContain('The keyword "Mercado" is the same as the rule description');
  });

  test('no warning for a keyword that only differs in case, nor for a hidden keyword already saved', async () => {
    api.on('GET /v1/regras', [{ ...RULES[0], nome: 'Mercado,atacado' }]);
    const other = await runCli(['rules', 'update', '71', '-k', 'mercado'], { home, api });
    const untouched = await runCli(['rules', 'update', '71', '--inactive'], { home, api });

    expect([other.exitCode, untouched.exitCode]).toEqual([0, 0]);
    expect(mutations(api).map((r) => r.body)).toMatchObject([{ nome: 'mercado' }, { nome: 'Mercado,atacado' }]);
    expect(other.stderr + untouched.stderr).not.toContain('same as the rule description');
  });

  test('a keyword with a comma is refused before anything is sent', async () => {
    const result = await runCli(['rules', 'update', '71', '--keyword', 'mercado,atacado'], { home, api });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('The keyword "mercado,atacado" has a comma');
    expect(mutations(api)).toEqual([]);
  });

  test('an unknown rule, an inactive account and --active with --inactive send nothing', async () => {
    const unknown = await runCli(['rules', 'update', '99', '--inactive'], { home, api });
    const inactive = await runCli(['rules', 'update', '71', '--account', '206'], { home, api });
    const both = await runCli(['rules', 'update', '71', '--active', '--inactive'], { home, api });
    const none = await runCli(['rules', 'update', '71'], { home, api });

    expect(unknown.exitCode).toBe(1);
    expect(unknown.stderr).toContain('Fill rule 99 not found.');
    expect(inactive.exitCode).toBe(1);
    expect(inactive.stderr).toContain('Conta Inativa Teste');
    expect(both.exitCode).toBe(1);
    expect(both.stderr).toContain('Cannot use --active and --inactive together.');
    expect(none.exitCode).toBe(1);
    expect(none.stderr).toContain('No changes specified.');
    expect(mutations(api)).toEqual([]);
  });
});
