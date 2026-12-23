import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, category, CREDIT_CARD_ACCOUNT, SAVINGS_ACCOUNT } from './fixtures.js';
import { FakeEditor } from './import-edit-harness.js';
import { CONNECTIONS, mockStatement, SINCE, type BankTransaction } from './import-harness.js';

// Issue #366: a row the server marks as a transfer (`_ca.st`) keeps its rule in `_ca.c.te` (value >= 0)
// or `_ca.c.ts` (value < 0), like the web's `ja` map, and the rule names the other Account in `contaT`.
// Fictional ids. 201 is Conta Teste (connection account 301), 204 Poupança Teste, 202 Cartão Teste.
// Categories: 10 Alimentação (d), 20 Salário (r), 30 Transferência (t, tipoL 15).

const IN_ID = 'aaaa1111-1111-4000-8000-000000000001';
const OUT_ID = 'bbbb2222-2222-4000-8000-000000000002';
const NO_CATEGORY_ID = 'cccc3333-3333-4000-8000-000000000003';

const INCOMING: BankTransaction = {
  integrationId: IN_ID,
  descricao: 'Ted Recebida',
  valor: 15,
  data: '2026-10-07',
  moeda: 1,
  _ca: {
    st: true,
    c: {
      r: { categoria: { v: '20' }, descricao: { v: 'Receita Errada' }, tags: { v: [501] } },
      te: { categoria: { v: '30' }, descricao: { v: 'Da Poupanca' }, tags: { v: [502] }, contaT: { v: 204 } },
      ts: { categoria: { v: '30' }, descricao: { v: 'Saida Errada' }, tags: { v: [503] }, contaT: { v: 202 } },
    },
  },
};

const OUTGOING: BankTransaction = {
  integrationId: OUT_ID,
  descricao: 'Ted Enviada',
  valor: -40,
  data: '2026-10-08',
  moeda: 1,
  _ca: {
    st: true,
    c: {
      d: { categoria: { v: '10' }, descricao: { v: 'Despesa Errada' }, tags: { v: [501] } },
      te: { categoria: { v: '30' }, descricao: { v: 'Entrada Errada' }, tags: { v: [503] }, contaT: { v: 202 } },
      ts: { categoria: { v: '30' }, descricao: { v: 'Para a Poupanca' }, tags: { v: [502] }, contaT: { v: '204' } },
    },
  },
};

let api: MockApi;
let home: TestHome;
let fake: FakeEditor;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/integracao/connections', CONNECTIONS);
  api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [...ACCOUNTS_RESPONSE.items, SAVINGS_ACCOUNT] });
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/lancamentos/duplicidade', {});
  api.on('GET /v2/lancamentos', { list: [], meta: { total: 0, page: 1, pageSize: 500 } });
  api.on('POST /v1/integracao/transactions/markImported', {});
  api.on('POST /v1/lancamentos/conciliacao', {});
  api.on('POST /v1/lancamentos/importar', {});
  home = createHome(MANUAL_AUTH);
  fake = new FakeEditor();
});

afterEach(() => {
  api.stop();
  home.cleanup();
  fake.cleanup();
});

function cli(args: string[], extraEnv: Record<string, string> = {}) {
  return runCli(['entries', 'import', ...args, '-a', '201', '--since', SINCE], { home, api, extraEnv });
}

function imported(): unknown {
  const importing = mutations(api).find((request) => request.path === '/v1/lancamentos/importar');
  return (importing?.body as { lancamentos: unknown } | undefined)?.lancamentos;
}

/** The web's body for the two rules above (`v()`, mdb.js 21039-21086), written out by hand. */
const WEB_BODY = [
  {
    integrationId: IN_ID,
    moeda: 1,
    descricao: 'Da Poupanca',
    conta: 201,
    categoria: 30,
    tags: [502],
    confirmado: true,
    conciliado: true,
    dataCompetencia: '2026-10-07',
    dataPrevista: '2026-10-07',
    dataEfetiva: '2026-10-07',
    valorPrevisto: 15,
    valorEfetivo: 15,
    transferencia: true,
    contaT: 204,
    contaOrigem: 204,
    contaDestino: 201,
    valorT: 15,
    valorPrevistoT: 15,
    valorEfetivoT: 15,
  },
  {
    integrationId: OUT_ID,
    moeda: 1,
    descricao: 'Para a Poupanca',
    conta: 201,
    categoria: 30,
    tags: [502],
    confirmado: true,
    conciliado: true,
    dataCompetencia: '2026-10-08',
    dataPrevista: '2026-10-08',
    dataEfetiva: '2026-10-08',
    valorPrevisto: -40,
    valorEfetivo: -40,
    transferencia: true,
    contaT: 204,
    contaOrigem: 201,
    contaDestino: 204,
  },
];

describe('entries import: a transfer rule (#366)', () => {
  test('list reads the te bucket for a positive value and the ts bucket for a negative one', async () => {
    mockStatement(api, [INCOMING, OUTGOING]);

    const result = await cli(['list', '--json']);

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    const rows = JSON.parse(result.stdout).transactions;
    expect(rows.map((row: Record<string, unknown>) => ({
      suggestedCategory: row.suggestedCategory,
      category: row.category,
      description: row.description,
      suggestedTagIds: row.suggestedTagIds,
      transferAccount: row.transferAccount,
    }))).toEqual([
      {
        suggestedCategory: { id: 30, name: 'Transferência', source: 'rule' },
        category: '30',
        description: 'Da Poupanca',
        suggestedTagIds: [502],
        transferAccount: '204',
      },
      {
        suggestedCategory: { id: 30, name: 'Transferência', source: 'rule' },
        category: '30',
        description: 'Para a Poupanca',
        suggestedTagIds: [502],
        transferAccount: '204',
      },
    ]);
    expect(mutations(api)).toHaveLength(0);
  });

  test('the list and the dry run name the other account next to the category', async () => {
    mockStatement(api, [OUTGOING]);

    const listed = await cli(['list']);
    const dry = await cli(['run', '--edit', '--dry-run'], { EDITOR: fake.script([null]) });

    expect(listed.exitCode).toBe(0);
    expect(listed.stdout).toContain('Transferência -> 204');
    expect(dry.exitCode).toBe(0);
    expect(dry.stdout).toContain('Transferência -> 204');
    expect(mutations(api)).toHaveLength(0);
  });

  test('a transfer rule without a transfer category gets the default transfer category, as the web forces it', async () => {
    mockStatement(api, [{
      integrationId: NO_CATEGORY_ID,
      descricao: 'Ted Sem Categoria',
      valor: -7,
      data: '2026-10-09',
      _ca: { st: true, c: { ts: { categoria: { v: '10' }, contaT: { v: 204 } } } },
    }]);

    const result = await cli(['list', '--json']);

    expect(result.exitCode).toBe(0);
    const [row] = JSON.parse(result.stdout).transactions;
    expect(row.suggestedCategory).toEqual({ id: 30, name: 'Transferência', source: 'transfer' });
    expect(row.category).toBe('30');
    expect(row.transferAccount).toBe('204');
  });

  test('list --json fed back to run --plan imports both rows as transfers with the body the web builds', async () => {
    mockStatement(api, [INCOMING, OUTGOING]);
    const listed = await cli(['list', '--json']);
    expect(listed.exitCode).toBe(0);
    const plan = join(home.dir, 'plan.json');
    writeFileSync(plan, listed.stdout);

    const result = await cli(['run', '--plan', plan, '--yes', '--json']);

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).imported.map((item: { transferAccountId: number | null }) => item.transferAccountId))
      .toEqual([204, 204]);
    expect(imported()).toEqual(WEB_BODY);
  });

  test('a duplicate transfer row keeps its rule account in the list, and the list still plans as is', async () => {
    const toCard = { ...INCOMING, _ca: { st: true, c: { te: { categoria: { v: '30' }, contaT: { v: 202 } } } } };
    mockStatement(api, [toCard, OUTGOING]);
    api.on('GET /v1/lancamentos/duplicidade', { '2026-10-07': [{ id: 77, valor: 15 }] });
    const listed = await cli(['list', '--json']);
    expect(listed.exitCode).toBe(0);
    expect(JSON.parse(listed.stdout).transactions[0]).toMatchObject({ action: 'skip', duplicateOf: 77, transferAccount: '202' });
    const plan = join(home.dir, 'plan.json');
    writeFileSync(plan, listed.stdout);

    const result = await cli(['run', '--plan', plan, '--dry-run', '--json']);

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    const run = JSON.parse(result.stdout);
    expect(run.skipped).toEqual([{ integrationId: IN_ID, prefix: 'aaaa1111', reason: 'plan' }]);
    expect(run.imported.map((item: { integrationId: string; transferAccountId: number }) => [item.integrationId, item.transferAccountId]))
      .toEqual([[OUT_ID, 204]]);
    expect(mutations(api)).toHaveLength(0);
  });

  test('--edit shows the other account after "->" and imports the transfer from the untouched line', async () => {
    mockStatement(api, [OUTGOING]);
    const editor = fake.script([null]);

    const result = await cli(['run', '--edit', '--yes', '--json'], { EDITOR: editor });

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    expect(fake.seen(1)).toContain('import bbbb2222 2026-10-08 -40.00 Transferência -> 204 | Para a Poupanca\n');
    expect(imported()).toEqual([WEB_BODY[1]]);
  });

  test('--plan refuses a card, the same account, and a non-transfer category, and writes nothing', async () => {
    mockStatement(api, [INCOMING, OUTGOING]);
    const plan = join(home.dir, 'plan.json');
    const refusal = async (item: Record<string, unknown>) => {
      writeFileSync(plan, JSON.stringify({ transactions: [item] }));
      const result = await cli(['run', '--plan', plan, '--yes', '--json']);
      expect(result.exitCode).toBe(1);
      return (JSON.parse(result.stderr) as { error: string }).error;
    };

    expect(await refusal({ id: 'aaaa1111', action: 'import', category: 30, transferAccount: 'Cartão Teste' }))
      .toContain('aaaa1111: with a credit card, the import only writes an invoice payment: money out (negative value)');
    expect(await refusal({ id: 'aaaa1111', action: 'import', category: 30, transferAccount: 201 }))
      .toContain('aaaa1111: A transfer needs two different accounts: origin and destination would both be account 201.');
    expect(await refusal({ id: 'bbbb2222', action: 'import', category: 10, transferAccount: 204 }))
      .toContain('bbbb2222: a transfer needs a transfer category, and "Alimentação" is not one.');
    expect(mutations(api)).toHaveLength(0);
  });
});

// Issue #454: money out of the statement to a card (202 Cartão Teste) pays its invoice. The body is the web's
// `v()` (mdb.js 21039-21097) for tipo `t` on a checking account, written out by hand: no invoice date and no plastico.
describe('entries import: an invoice payment (#454)', () => {
  const PIX_ID = 'dddd4444-4444-4000-8000-000000000004';
  const PIX: BankTransaction = { integrationId: PIX_ID, descricao: 'Pix Fatura', valor: -300, data: '2026-10-08', moeda: 1 };
  const PAYMENT_BODY = {
    integrationId: PIX_ID,
    moeda: 1,
    descricao: 'Pix Fatura',
    conta: 201,
    categoria: 31,
    tags: [],
    confirmado: true,
    conciliado: true,
    dataCompetencia: '2026-10-08',
    dataPrevista: '2026-10-08',
    dataEfetiva: '2026-10-08',
    valorPrevisto: -300,
    valorEfetivo: -300,
    transferencia: true,
    contaT: 202,
    contaOrigem: 201,
    contaDestino: 202,
  };

  beforeEach(() => {
    api.on('GET /v1/cadastros/categorias', {
      ...CATEGORIES_RESPONSE,
      items: [...CATEGORIES_RESPONSE.items, category(31, 'Pagamento de cartão', 't', { sistema: true, tipoL: 18 })],
    });
  });

  function planFile(item: Record<string, unknown>): string {
    const plan = join(home.dir, 'plan.json');
    writeFileSync(plan, JSON.stringify({ transactions: [item] }));
    return plan;
  }

  test('--plan imports the row as the transfer the web sends, from the paying account to the card', async () => {
    mockStatement(api, [PIX]);
    const plan = planFile({ id: 'dddd4444', action: 'import', category: 'Pagamento de cartão', transferAccount: 'Cartão Teste' });

    const result = await cli(['run', '--plan', plan, '--yes', '--json']);

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).imported).toMatchObject([{ categoryId: 31, transferAccountId: 202, value: -300, status: 'reconciled' }]);
    expect(imported()).toEqual([PAYMENT_BODY]);
  });

  test('--edit imports the untouched line of a rule that names the card', async () => {
    mockStatement(api, [{ ...PIX, _ca: { st: true, c: { ts: { categoria: { v: '31' }, contaT: { v: 202 } } } } }]);

    const result = await cli(['run', '--edit', '--yes', '--json'], { EDITOR: fake.script([null]) });

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    expect(fake.seen(1)).toContain('import dddd4444 2026-10-08 -300.00 Pagamento de cartão -> 202 | Pix Fatura\n');
    expect(imported()).toEqual([PAYMENT_BODY]);
  });

  test.each([
    ['money in from the card, by the written sign', -300, 300, 'dddd4444: with a credit card, the import only writes an invoice payment'],
    ['a zero value, which is not money in', 0, undefined, 'dddd4444: the value is zero.'],
  ])('refuses %s, and nothing is written', async (_case, valor, value, message) => {
    mockStatement(api, [{ ...PIX, valor }]);

    const result = await cli(['run', '--plan', planFile({ id: 'dddd4444', action: 'import', category: 31, value, transferAccount: 202 }), '--yes', '--json']);

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stderr).error).toContain(message);
    expect(mutations(api)).toHaveLength(0);
  });

  test("a transfer on the card's own statement is refused, and nothing is written", async () => {
    api.on('GET /v1/integracao/connections', [
      { id: 501, status: 'UPDATED', markImportedWindowDays: 0, accounts: [{ id: 301, type: 'CARTAO', conta: 202 }] },
    ]);
    api.on(`GET /v1/cartoes/202/fatura/${CREDIT_CARD_ACCOUNT.proximoVencimento?.slice(0, 10)}`, {
      vencimento: '2026-01-16', fechamento: '2026-01-08', valor: 0, lancamentos: [],
    });
    mockStatement(api, [{ ...PIX, valor: -300 }]);
    const plan = planFile({ id: 'dddd4444', action: 'import', category: 31, transferAccount: 201 });

    const result = await runCli(['entries', 'import', 'run', '-a', '202', '--since', SINCE, '--plan', plan, '--yes', '--json'], { home, api });

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stderr).error).toContain('dddd4444: with a credit card, the import only writes an invoice payment');
    expect(mutations(api)).toHaveLength(0);
  });
});
