import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, SAVINGS_ACCOUNT, cardInvoice, sessionWithUsage } from './fixtures.js';
import { serveCreate } from './entry-routes.js';

// #418: entries create takes the fields the usage settings add (document number, contact,
// center, payment method, project, accrual date) as optional flags, and refuses before the
// POST only when the account's settings make a field required ("Campos obrigatórios") or
// require a subcategory ("Uso obrigatório de subcategorias"). The web checks the required
// fields as its import does (mdb.js 22106-22116) and hides parent categories when
// subcategories are required (mdb.js 12100-12108). The settings come from the session state (#429).

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [...ACCOUNTS_RESPONSE.items, SAVINGS_ACCOUNT] });
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  serveCreate(api, 9, { descricao: 'Feira', valor: -30, data: '2026-01-05', status: 'conciliado' });
  home = createHome({ ...MANUAL_AUTH, aliases: { accounts: [], categories: [], tags: [] } });
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

function requireSettings(settings: Record<string, unknown>): void {
  api.on('GET /v1/frontend/sessao', sessionWithUsage(settings));
}

function create(...extra: string[]): ReturnType<typeof runCli> {
  return runCli(['entries', 'create', '-a', '201', '-d', 'Feira', '-v', '30', '-c', '11', '-D', '2026-01-05', ...extra], { home, api });
}

describe('entries create: the usage settings fields (#418)', () => {
  test('the flags go into the payload under the web names, and without them the fields stay out', async () => {
    const bare = await create('--json');
    const result = await create(
      '--document', 'NF-7', '--contact', '5', '--cost-center', '6', '--payment-method', '8', '--project', '7', '--accrual-date', '2025-12-31', '--json',
    );

    expect(bare.exitCode).toBe(0);
    expect(result.exitCode).toBe(0);
    const [withoutFlags, withFlags] = mutations(api);
    for (const field of ['ndocumento', 'contato', 'centro', 'forma', 'projeto', 'dataCompetencia']) {
      expect(withoutFlags.body).not.toHaveProperty(field);
    }
    expect(withFlags.body).toMatchObject({ ndocumento: 'NF-7', contato: 5, centro: 6, forma: 8, projeto: 7, dataCompetencia: '2025-12-31' });
  });

  test('a required field the entry lacks is refused before the POST, naming every missing flag', async () => {
    requireSettings({ ndocumentoO: true, contatosO: true, centrosO: true, formasO: true, projetosO: true });
    const result = await create('--contact', '5');

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('require these entry fields: --document, --cost-center, --payment-method, --project.');
    expect(mutations(api)).toEqual([]);
  });

  test('--dry-run is refused the same way', async () => {
    requireSettings({ projetosO: true });
    const result = await create('--dry-run');

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('require these entry fields: --project.');
  });

  test('with every required flag given the entry is created', async () => {
    requireSettings({ ndocumentoO: true, contatosO: true, centrosO: true, formasO: true, projetosO: true });
    const result = await create('--document', 'NF-7', '--contact', '5', '--cost-center', '6', '--payment-method', '8', '--project', '7', '--json');

    expect(result.exitCode).toBe(0);
    expect(mutations(api)).toHaveLength(1);
  });

  test('a transfer needs no contact, center or project, but still the payment method', async () => {
    requireSettings({ contatosO: true, centrosO: true, projetosO: true, formasO: true });
    const result = await runCli(['entries', 'create', '-a', '201', '-T', 'transfer', '--to-account', '204', '-d', 'Reserva', '-v', '500', '-D', '2026-01-05'], { home, api });

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('require these entry fields: --payment-method.');
    expect(mutations(api)).toEqual([]);
  });

  test('a credit card purchase needs no payment method: the web asks it only outside a card', async () => {
    requireSettings({ formasO: true });
    api.on('GET /v1/cartoes/202/fatura/2025-12-16', cardInvoice('2025-12-16', '2025-12-08'));
    api.on('GET /v1/cartoes/202/fatura/2026-01-16', cardInvoice('2026-01-16', '2026-01-08'));
    const result = await runCli(['entries', 'create', '-a', '202', '-d', 'Voo', '-v', '10', '-c', '11', '-D', '2026-01-05', '--dry-run'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(result.output).not.toContain('--payment-method');
  });

  test('a transfer keeps its top-level transfer category when subcategories are required', async () => {
    requireSettings({ subcategoriasObr: true });
    const result = await runCli(
      ['entries', 'create', '-a', '201', '-T', 'transfer', '--to-account', '204', '-c', '30', '-d', 'Reserva', '-v', '500', '-D', '2026-01-05', '--json'],
      { home, api },
    );

    expect(result.exitCode).toBe(0);
    expect(mutations(api)).toHaveLength(1);
  });

  test('a parent category is refused when subcategories are required, and its subcategory passes', async () => {
    requireSettings({ subcategoriasObr: true });
    const parent = await runCli(['entries', 'create', '-a', '201', '-d', 'Feira', '-v', '30', '-c', '10', '-D', '2026-01-05'], { home, api });

    expect(parent.exitCode).toBe(1);
    expect(parent.output).toContain('Category "Alimentação" (10) is a parent category');
    expect(mutations(api)).toEqual([]);

    const child = await create('--json');

    expect(child.exitCode).toBe(0);
    expect(mutations(api)).toHaveLength(1);
  });

  test('--accrual-date on a credit card is refused: the purchase date is its competence', async () => {
    const result = await runCli(['entries', 'create', '-a', '202', '-d', 'Voo', '-v', '10', '-c', '10', '-D', '2026-01-05', '--accrual-date', '2025-12-31'], { home, api });

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('--accrual-date does not apply to a credit card');
    expect(mutations(api)).toEqual([]);
  });

  test('an ID that is not a positive integer is refused before any request', async () => {
    const result = await create('--contact', 'abc');

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('Invalid ID in --contact: "abc"');
    expect(api.requests).toEqual([]);
  });

  test('an empty or blank --document is refused before any request', async () => {
    for (const document of ['', '   ']) {
      const result = await create('--document', document);

      expect(result.exitCode).toBe(1);
      expect(result.output).toContain('--document cannot be empty.');
    }
    expect(api.requests).toEqual([]);
  });

  test('an accrual date that is not a calendar day is refused', async () => {
    const result = await create('--accrual-date', '2026-02-30');

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('Invalid accrual date: "2026-02-30"');
    expect(api.requests).toEqual([]);
  });
});
