import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type CliResult, type MockApi, type TestHome } from './helpers.js';
import { CATEGORIES_RESPONSE, category } from './fixtures.js';

// 10 Alimentação > 11 Alimentação/Mercado, 20 Salário (income), 30 Transferência (system), 40 Outros.
let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

function update(args: string[], stdin?: string): Promise<CliResult> {
  return runCli(['categories', 'update', ...args], { home, api, stdin });
}

describe('categories list', () => {
  test('--json carries the parent ID, null on a top-level category', async () => {
    const result = await runCli(['categories', 'list', '--json'], { home, api });

    expect(result.exitCode).toBe(0);
    const parents = JSON.parse(result.stdout).map((c: { id: number; parent: number | null }) => [c.id, c.parent]);
    expect(parents).toEqual([[10, null], [11, 10], [20, null], [30, null], [40, null]]);
  });
});

describe('categories update --parent', () => {
  test('sends the whole category with the new parent and the leaf name, as the web dialog does', async () => {
    api.on('PUT /v1/cadastros/categorias/11', category(11, 'Outros/Mercado', 'd', { pai: 40 }));

    const result = await update(['11', '--parent', 'outros', '--yes', '--json']);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ id: 11, pai: 40 });
    const { nome: _path, ...untouched } = category(11, 'Alimentação/Mercado', 'd');
    expect(mutations(api).map((request) => request.body)).toEqual([{ ...untouched, nome: 'Mercado', pai: '40' }]);
  });

  test('--no-parent sends pai 0', async () => {
    api.on('PUT /v1/cadastros/categorias/11', category(11, 'Mercado', 'd'));

    const result = await update(['11', '--no-parent', '--yes']);

    expect(result.exitCode).toBe(0);
    expect(mutations(api)[0].body).toMatchObject({ nome: 'Mercado', pai: 0 });
  });

  test('asks before the move, naming both categories, and saves on "y"', async () => {
    api.on('PUT /v1/cadastros/categorias/40', category(40, 'Alimentação/Outros', 'd', { pai: 10 }));

    const result = await update(['40', '--parent', '10'], 'y\n');

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Move category "Outros" (40) under "Alimentação" (10)?');
    expect(mutations(api)[0].body).toMatchObject({ nome: 'Outros', pai: '10' });
  });

  test.each(['--parent=40', '--no-parent'])('saves nothing when %s is not confirmed', async (flag) => {
    const result = await update(['11', flag], 'n\n');

    expect(result.exitCode).toBe(0);
    expect(result.output).toContain('Update cancelled');
    expect(mutations(api)).toHaveLength(0);
  });

  test('--json without --yes is refused before any request', async () => {
    const result = await update(['11', '--parent', '40', '--json']);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('requires --yes');
    expect(api.requests).toHaveLength(0);
  });

  test('the parent it already has needs no confirmation', async () => {
    api.on('PUT /v1/cadastros/categorias/11', category(11, 'Alimentação/Feira', 'd', { pai: 10 }));

    const result = await update(['11', '--parent', '10', '--name', 'Feira']);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toContain('(y/N)');
    expect(mutations(api)[0].body).toMatchObject({ nome: 'Feira', pai: 10 });
  });
});

describe('categories update --parent refuses what the web does not offer', () => {
  test.each([
    ['the category itself', '40', '40', "can't be its own subcategory"],
    ['its own subcategory (a cycle)', '10', '11', 'has subcategories'],
    ['any parent for a category with subcategories', '10', '40', 'has subcategories'],
    ['a parent that is a subcategory', '40', '11', 'is already a subcategory'],
    ['a parent of another type', '40', '20', 'must be the same type'],
    ['a transfer category', '40', '30', 'Transfer categories cannot have subcategories'],
  ])('%s', async (_case, id, parent, message) => {
    const result = await update([id, '--parent', parent, '--yes']);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain(message);
    expect(mutations(api)).toHaveLength(0);
  });

  test('an inactive parent', async () => {
    api.on('GET /v1/cadastros/categorias', {
      ...CATEGORIES_RESPONSE,
      items: [...CATEGORIES_RESPONSE.items, category(41, 'Arquivado', 'd', { status: false })],
    });

    const result = await update(['40', '--parent', '41', '--yes']);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('is inactive');
    expect(mutations(api)).toHaveLength(0);
  });
});
