import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, CHECKING_ACCOUNT, CURRENCIES_RESPONSE } from './fixtures.js';
import { serveCreate, serveEntry } from './entry-routes.js';
import type { Entry } from '../src/types/index.js';

// A write's text report shows a figure in the account's currency, whose symbol needs the currency
// list (GET /v1/cadastros/contas/moedas). The list is read before the write: read after it, a
// failure would fail a run that already saved, and the retry would write twice. --json shows no
// figure, so it reads no list. One case per write that reports a figure in an account's currency.

let api: MockApi;
let home: TestHome;

const DOLLAR_ACCOUNT = { ...CHECKING_ACCOUNT, id: 211, nome: 'Conta Dólar Teste', moeda: 2 };
const CURRENCIES = '/v1/cadastros/contas/moedas';

const DOLLAR_ENTRY: Entry & { id: number } = {
  id: 90,
  descricao: 'Compra Teste',
  conta: 211,
  categoria: 10,
  tipo: 'd',
  valor: -42.5,
  data: '2026-01-05',
  dataPrevista: '2026-01-05',
  status: 'conciliado',
  conciliado: true,
  tags: [],
  observacoes: '',
};

const WRITES = [
  { name: 'accounts create', args: ['accounts', 'create', '--name', 'Reserva', '--type', '100', '--currency', '2'] },
  { name: 'accounts update', args: ['accounts', 'update', '211', '--name', 'Conta Dólar Nova'] },
  { name: 'entries create', args: ['entries', 'create', '-a', '211', '-d', 'Compra Teste', '-v', '-10', '-c', '10', '-D', '2026-01-05'] },
  { name: 'entries update', args: ['entries', 'update', '90', '-d', 'Compra Nova'] },
] as const;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [...ACCOUNTS_RESPONSE.items, DOLLAR_ACCOUNT] });
  api.on('POST /v1/cadastros/contas', (req) => ({ ...CHECKING_ACCOUNT, id: 2000, ...(req.body as object) }));
  api.on('PUT /v1/cadastros/contas/211', (req) => ({ ...DOLLAR_ACCOUNT, ...(req.body as object) }));
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  serveCreate(api);
  serveEntry(api, DOLLAR_ENTRY);
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

describe('a write reads its currency symbol before it writes', () => {
  for (const write of WRITES) {
    test(`${write.name}: a currency list that cannot be read stops the run before any write`, async () => {
      api.fail(`GET ${CURRENCIES}`, 500, { message: 'currencies down' });

      const result = await runCli([...write.args], { home, api });

      expect(result.exitCode).toBe(1);
      expect(mutations(api)).toHaveLength(0);
      // Positive control: the run got as far as the currency list.
      expect(api.requests.filter((r) => r.path === CURRENCIES)).toHaveLength(1);
    });

    test(`${write.name}: with the list, the run writes once and shows the figure in dollars`, async () => {
      api.on(`GET ${CURRENCIES}`, CURRENCIES_RESPONSE);

      const result = await runCli([...write.args], { home, api });

      expect(result.exitCode).toBe(0);
      expect(mutations(api)).toHaveLength(1);
      expect(result.stdout).toContain('US$');
    });

    test(`${write.name}: --json reads no currency list and still writes`, async () => {
      api.fail(`GET ${CURRENCIES}`, 500, { message: 'currencies down' });

      const result = await runCli([...write.args, '--json'], { home, api });

      expect(result.exitCode).toBe(0);
      expect(mutations(api)).toHaveLength(1);
      expect(api.requests.filter((r) => r.path === CURRENCIES)).toHaveLength(0);
    });
  }
});
