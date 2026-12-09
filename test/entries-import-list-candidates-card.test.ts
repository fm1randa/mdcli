import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, MANUAL_AUTH, mutations, offContract, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, CHECKING_ACCOUNT, CREDIT_CARD_ACCOUNT, firstInvoice } from './fixtures.js';
import { mockStatement, SINCE } from './import-harness.js';
import type { CardInvoiceEntry } from '../src/types/index.js';

// Cartão Teste is 202, proximoVencimento 2026-01-16T00:00:00. Connection account 302 is not that id.
const CARD_LINK = [
  { id: 501, status: 'UPDATED', accounts: [{ id: 302, type: 'CONTA CORRENTE', conta: 202 }] },
];
const TX = '56565656-1111-4000-8000-000000000001';
const INVOICE = '/v1/cartoes/202/fatura/2026-01-16';
const NO_DUE_DATE =
  'Card 202 has no next due date in Meu Dinheiro, so there is no current invoice to find matching entries in. ' +
  "Set the card's due date in the web app (edit the card), then run the import again.";

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/integracao/connections', CARD_LINK);
  api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/lancamentos/duplicidade', {});
  mockStatement(api, [{
    integrationId: TX,
    descricao: 'Compra no cartao',
    valor: -12.34,
    data: '2026-10-07',
    moeda: 1,
    ndocumento: 'DOC-1',
    _ca: { c: { d: { categoria: { v: '10' } } } },
  }], { connectionAccount: 302 });
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

function cli(args: string[]) {
  return runCli(args, { home, api });
}

function list(args: string[] = []) {
  return cli(['entries', 'import', 'list', '-a', '202', '--since', SINCE, '--json', ...args]);
}

function invoice(items: CardInvoiceEntry[]) {
  api.on(`GET ${INVOICE}`, {
    lancamentos: items,
    vencimento: '2026-01-16',
    fechamento: '2026-01-08',
    valor: -12.34,
  });
}

describe('entries import list card candidates', () => {
  test('matches the invoice dataCompetencia, not the purchase date or dataPrevista, like the web', async () => {
    invoice([
      {
        id: 777, descricao: 'Compra Ficticia', valor: -12.34, data: '2026-01-01',
        dataPrevista: '2026-01-16', dataCompetencia: '2026-10-08', categoria: 10,
      },
      {
        id: 778, descricao: 'So Compra', valor: -12.34, data: '2026-10-07',
        dataCompetencia: '2026-01-02', dataPrevista: '2026-10-07', categoria: 11,
      },
      {
        id: 780, descricao: 'Sinal Trocado', valor: 12.34, data: '2026-10-07', dataCompetencia: '2026-10-07', categoria: 20,
      },
    ]);
    api.on('GET /v1/lancamentos/duplicidade', { '2026-10-07': [{ id: 77, valor: -12.34 }] });

    const result = await list();

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
    const body = JSON.parse(result.stdout);
    expect(body.search).toEqual({ from: null, to: null });
    expect(body.ai).toBe('unused');
    expect(body.transactions[0].duplicateOf).toBe(77);
    expect(body.transactions[0].entry).toBe(777);
    expect(body.transactions[0].action).toBe('conciliate');
    expect(body.transactions[0].candidates).toEqual([
      { id: 778, date: '2026-01-02', value: -12.34, description: 'So Compra', categoryId: 11 },
      { id: 780, date: '2026-10-07', value: 12.34, description: 'Sinal Trocado', categoryId: 20 },
      { id: 777, date: '2026-10-08', value: -12.34, description: 'Compra Ficticia', categoryId: 10 },
    ]);
    expect(api.requests.some((r) => r.path === INVOICE)).toBe(true);
    expect(api.requests.some((r) => r.path === '/v2/lancamentos')).toBe(false);
    expect(api.requests.some((r) => r.path.includes('primeiraFatura'))).toBe(false);
    expect(mutations(api)).toHaveLength(0);
  });

  test('lists an invoice item more than two days away without conciliating', async () => {
    invoice([
      { id: 781, descricao: 'Longe', valor: -12.34, data: '2026-10-07', dataCompetencia: '2026-10-04', categoria: 10 },
    ]);

    const result = await list();

    expect(result.exitCode).toBe(0);
    const row = JSON.parse(result.stdout).transactions[0];
    expect(row.candidates).toEqual([
      { id: 781, date: '2026-10-04', value: -12.34, description: 'Longe', categoryId: 10 },
    ]);
    expect(row.entry).toBeNull();
    expect(row.action).toBe('import');
    expect(api.requests.some((r) => r.path === '/v2/lancamentos')).toBe(false);
  });

  test('lists the whole invoice, even an item well before the statement, and a plan may conciliate it', async () => {
    invoice([
      { id: 783, descricao: 'Antes do extrato', valor: -12.34, data: '2026-09-22', dataCompetencia: '2026-09-22', categoria: 10 },
    ]);

    const listed = await list();

    expect(listed.exitCode).toBe(0);
    const row = JSON.parse(listed.stdout).transactions[0];
    expect(row.candidates).toEqual([
      { id: 783, date: '2026-09-22', value: -12.34, description: 'Antes do extrato', categoryId: 10 },
    ]);
    expect(row.entry).toBeNull();

    const plan = join(home.dir, 'plan.json');
    writeFileSync(plan, JSON.stringify({ transactions: [{ id: TX.slice(0, 8), action: 'conciliate', entry: 783 }] }));
    const result = await cli(['entries', 'import', 'run', '-a', '202', '--since', SINCE, '--plan', plan, '--dry-run', '--json']);

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).conciliated).toEqual([expect.objectContaining({ integrationId: TX, entryId: 783 })]);
    expect(mutations(api)).toHaveLength(0);
  });

  test('lists invoice candidates when the statement has no period', async () => {
    api.on('GET /v1/integracao/account/302/transactions', {
      saldo: 0,
      lancamentos: [{ integrationId: TX, descricao: 'Compra no cartao', valor: -12.34, data: '2026-10-07', moeda: 1 }],
    });
    invoice([{ id: 784, descricao: 'Sem periodo', valor: -12.34, data: '2026-10-07', dataCompetencia: '2026-10-07', categoria: 10 }]);

    const result = await list();

    expect(result.exitCode).toBe(0);
    const row = JSON.parse(result.stdout).transactions[0];
    expect(row.candidates).toEqual([
      { id: 784, date: '2026-10-07', value: -12.34, description: 'Sem periodo', categoryId: 10 },
    ]);
    expect(row.entry).toBe(784);
  });

  test('reads a dataCompetencia that carries a time', async () => {
    invoice([
      { id: 782, descricao: 'Com hora', valor: -12.34, data: '2026-10-06', dataCompetencia: '2026-10-06T00:00:00', dataPrevista: '2026-01-16T00:00:00', categoria: 10 },
    ]);

    const result = await list();

    expect(result.exitCode).toBe(0);
    const row = JSON.parse(result.stdout).transactions[0];
    expect(row.candidates).toEqual([
      { id: 782, date: '2026-10-06', value: -12.34, description: 'Com hora', categoryId: 10 },
    ]);
    expect(row.action).toBe('conciliate');
  });

  test('rejects --search-from or --search-to on a card, naming the flags to remove', async () => {
    invoice([]);
    for (const args of [['--search-from', '2026-09-01'], ['--search-to', '2026-10-20']]) {
      api.requests.length = 0;
      const result = await list(args);
      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe('');
      expect(JSON.parse(result.stderr).error).toBe(
        'A credit card takes no search window: candidates come from the card invoice. Remove --search-from and --search-to.',
      );
      expect(api.requests.some((r) => r.path === INVOICE || r.path.includes('/fatura'))).toBe(false);
      expect(api.requests.some((r) => r.path === '/v2/lancamentos')).toBe(false);
    }
    expect(mutations(api)).toHaveLength(0);
  });

  test('fails when proximoVencimento is missing or not a calendar date, without loading any invoice', async () => {
    const { proximoVencimento: _omit, ...withoutDue } = CREDIT_CARD_ACCOUNT;
    api.on('GET /v1/cartoes/202/primeiraFatura', firstInvoice(202, '2026-02-21T00:00:00', '2026-02-13T00:00:00'));
    const cards = [withoutDue, { ...CREDIT_CARD_ACCOUNT, proximoVencimento: '2026-02-31T00:00:00' }];
    for (const card of cards) {
      api.requests.length = 0;
      api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [CHECKING_ACCOUNT, card] });
      const result = await list();
      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe('');
      expect(JSON.parse(result.stderr).error).toBe(NO_DUE_DATE);
      expect(api.requests.some((r) => r.path.includes('primeiraFatura'))).toBe(false);
      expect(api.requests.some((r) => r.path.includes('/fatura'))).toBe(false);
      expect(api.requests.some((r) => r.path === '/v2/lancamentos')).toBe(false);
    }
    expect(mutations(api)).toHaveLength(0);
  });

  test('an invoice without lancamentos fails instead of listing no candidates', async () => {
    api.on(`GET ${INVOICE}`, offContract({ vencimento: '2026-01-16', fechamento: '2026-01-08', valor: -12.34 }));

    const result = await list();

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(JSON.parse(result.stderr).error).toBe(`GET ${INVOICE} did not return lancamentos`);
    expect(mutations(api)).toHaveLength(0);
  });

  test('import run on a card without a due date fails with what to do and writes nothing', async () => {
    const { proximoVencimento: _omit, ...withoutDue } = CREDIT_CARD_ACCOUNT;
    api.on('GET /v1/cartoes/202/primeiraFatura', firstInvoice(202, '2026-02-21T00:00:00', '2026-02-13T00:00:00'));
    api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [CHECKING_ACCOUNT, withoutDue] });

    const result = await cli(['entries', 'import', 'run', '-a', '202', '--since', SINCE, '--ids', TX.slice(0, 8), '--category', '10', '--yes']);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(NO_DUE_DATE);
    expect(api.requests.some((r) => r.path.includes('primeiraFatura') || r.path.includes('/fatura'))).toBe(false);
    expect(mutations(api)).toHaveLength(0);
  });

  test('does not load an invoice when the card statement is empty', async () => {
    api.on('GET /v1/integracao/account/302/transactions', {
      inicio: '2026-10-01', fim: '2026-10-10', saldo: 0, lancamentos: [],
    });
    invoice([{ id: 777, descricao: 'Compra Ficticia', valor: -12.34, data: '2026-10-08', categoria: 10 }]);

    const result = await list();

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).transactions).toEqual([]);
    expect(api.requests.some((r) => r.path === INVOICE)).toBe(false);
    expect(api.requests.some((r) => r.path === '/v2/lancamentos')).toBe(false);
    expect(mutations(api)).toHaveLength(0);
  });
});
