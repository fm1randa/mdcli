import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, TAG_PERSONAL, TAG_WORK } from './fixtures.js';
import type { Entry } from '../src/types/index.js';
import { serveCreate, serveEntry } from './entry-routes.js';

// #382: entries create/update resolve --tags like the import does. Fictional ids:
// 501 Trabalho (active), 502 Pessoal (inactive), 504 and 505 two active "Mercado".
// The web's tag picker lists only active tags, so an inactive or ambiguous tag
// is refused, by name, ID or Alias, before anything is written.
const MARKET_A = { id: 504, nome: 'Mercado', status: true, cor: '00FF00' };
const MARKET_B = { id: 505, nome: 'mercado', status: true, cor: '0000FF' };

const coffee = {
  id: 70,
  descricao: 'Café',
  tipo: 'd',
  valor: -12.5,
  data: '2026-01-12',
  dataPrevista: '2026-01-12',
  status: 'conciliado',
  conciliado: true,
  conta: 201,
  categoria: 10,
  tags: [],
} satisfies Entry;

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/cadastros/tags', [TAG_WORK, TAG_PERSONAL, MARKET_A, MARKET_B]);
  serveCreate(api);
  serveEntry(api, coffee);
  home = createHome({ ...MANUAL_AUTH, aliases: { accounts: [], categories: [], tags: [{ id: 502, name: 'pes' }] } });
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

const create = (tags: string) => runCli(['entries', 'create', '-a', '201', '-d', 'X', '-v', '1', '-c', '10', '-g', tags], { home, api });
const update = (tags: string) => runCli(['entries', 'update', '70', '-g', tags], { home, api });

describe('entries create/update --tags', () => {
  for (const [name, run] of [['create', create], ['update', update]] as const) {
    test(`${name} refuses an inactive tag by name, ID or Alias and writes nothing`, async () => {
      for (const input of ['Pessoal', '502', 'pes']) {
        const result = await run(input);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('The tag "Pessoal" (502) is inactive, so the web app does not offer it. Use an active tag (see: mdcli tags list --active)');
      }
      expect(mutations(api)).toEqual([]);
    });

    test(`${name} refuses a name two active tags share, naming both`, async () => {
      const result = await run('MERCADO');

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain('The name "MERCADO" belongs to more than one tag (504, 505): use the ID. See: mdcli tags list');
      expect(mutations(api)).toEqual([]);
    });

    test(`${name} refuses an ID no tag has`, async () => {
      const result = await run('999');

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain('No tag matches "999". See: mdcli tags list');
      expect(mutations(api)).toEqual([]);
    });
  }

  test('create sends active tags by name and ID', async () => {
    const result = await create('trabalho,504');

    expect(result.exitCode).toBe(0);
    const [request] = mutations(api);
    expect((request.body as { tags: number[] }).tags).toEqual([501, 504]);
  });
});
