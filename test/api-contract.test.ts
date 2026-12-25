import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { CONTRACT_INSTALLMENT, CONTRACT_RULE, CONTRACT_TRANSFER } from './contract-fixtures.js';
import { entryAnswer } from './entry-routes.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, CHECKING_ACCOUNT, CREDIT_CARD_ACCOUNT, entriesPage, SAVINGS_ACCOUNT, SAVINGS_GOALS, TAGS_RESPONSE } from './fixtures.js';
import { createHome, MANUAL_AUTH, mutations, offContract, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';

// #497: the format of an API answer is checked where it enters. A write built from a field in another
// format is not sent; a read shows the field as unknown and says so on stderr.
const INVOICE = '/v1/cartoes/202/fatura/2026-01-16';

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [CHECKING_ACCOUNT, { ...CREDIT_CARD_ACCOUNT, contada: 201 }, SAVINGS_ACCOUNT] });
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/cadastros/tags', TAGS_RESPONSE);
  api.on('PUT /v1/lancamentos/60', entryAnswer(60));
  api.on('PUT /v1/lancamentos/50', entryAnswer(50));
  api.on('DELETE /v1/lancamentos/60', null);
  api.on('PUT /v1/regras/71', CONTRACT_RULE);
  api.on('POST /v1/cartoes/202/pagar', { conta: 202, vencimento: '2026-01-16' });
  api.on('POST /v1/cartoes/202/reabrir', {});
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

const cli = (...args: string[]) => runCli(args, { home, api });
const writes = () => mutations(api).map((request) => `${request.method} ${request.path}`);

describe('a write built from an answer in another format', () => {
  // The #269/#270 error: `transferencia` typed boolean while the API sends a number, so the update sent
  // the wrong one back. Whichever side is wrong, the two no longer disagree in silence.
  test('entries update stops on the transferencia of #269 and names field, expected and received', async () => {
    api.on('GET /v1/lancamentos/50', offContract({ ...CONTRACT_TRANSFER, transferencia: true }));

    const result = await cli('entries', 'update', '50', '-d', 'Novo');

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('the command stopped and nothing was saved');
    expect(result.stderr).toContain('GET /v1/lancamentos/50');
    expect(result.stderr).toContain('transferencia: expected a number, received true');
    expect(writes()).toEqual([]);
  });

  test.each([
    [{ status: 'arquivado' }, 'status: expected one of: conciliado, confirmado, nconciliado, pendente, agendado, received "arquivado"'],
    [{ valor: '-250' }, 'valor: expected a number, received "-250"'],
    [{ dataPrevista: '10/01/2026' }, 'dataPrevista: expected a YYYY-MM-DD date, received "10/01/2026"'],
    [{ dataPrevista: undefined }, 'dataPrevista: expected a YYYY-MM-DD date, received nothing (missing field)'],
    [{ tags: '501' }, 'tags: expected a list, received "501"'],
    [{ tags: [501, '502'] }, 'tags[1]: expected a number, received "502"'],
    [{ agenda: 'mensal' }, 'agenda: expected an object, received "mensal"'],
    [{ agenda: { ...CONTRACT_INSTALLMENT.agenda, quantidade: '6' } }, 'agenda.quantidade: expected a number, received "6"'],
    [{ conciliado: 1 }, 'conciliado: expected true/false, received 1'],
    [{ descricao: null }, 'descricao: expected text, received null'],
    [{ observacoes: ['x'.repeat(80)] }, 'observacoes: expected text, received ["xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx...'],
  ])('entries update refuses %j', async (drift, message) => {
    api.on('GET /v1/lancamentos/60', offContract({ ...CONTRACT_INSTALLMENT, ...drift }));

    const result = await cli('entries', 'update', '60', '-n', 'nota', '--scope', 'this');

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(message);
    expect(writes()).toEqual([]);
  });

  test('a received value of 60 characters, quotes included, shows whole', async () => {
    api.on('GET /v1/lancamentos/60', offContract({ ...CONTRACT_INSTALLMENT, status: 'x'.repeat(58) }));

    const result = await cli('entries', 'update', '60', '-n', 'nota', '--scope', 'this');

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/received "x{58}"/);
    expect(result.stderr).not.toContain('...');
  });

  test('the whole contract passes, and a field the CLI does not model goes back untouched', async () => {
    api.on('GET /v1/lancamentos/60', CONTRACT_INSTALLMENT);
    api.on('GET /v1/lancamentos/50', CONTRACT_TRANSFER);

    const installment = await cli('entries', 'update', '60', '-n', 'nova nota', '--scope', 'this', '--json');
    const transfer = await cli('entries', 'update', '50', '-n', 'nova nota', '--json');

    expect([installment.exitCode, transfer.exitCode]).toEqual([0, 0]);
    expect(transfer.stderr).toBe('');
    const [first, second] = mutations(api).map((request) => request.body);
    expect(first).toMatchObject({ centro: 9, observacoes: 'nova nota', valor: -250, agenda: CONTRACT_INSTALLMENT.agenda, detalhes: CONTRACT_INSTALLMENT.detalhes });
    expect(second).toMatchObject({ contaOrigem: 201, contaDestino: 204, transferencia: true });

    // The nulls an update saves do not lock the entry: no plastic, nothing effective.
    api.on('GET /v1/lancamentos/60', { ...CONTRACT_INSTALLMENT, plastico: null, valorEfetivo: null, dataEfetiva: null, metaEconomia: null, categoria: null });
    api.on('GET /v1/lancamentos/50', { ...CONTRACT_TRANSFER, status: 'pendente', conciliado: false, valorEfetivo: null, valorEfetivoT: null, dataEfetiva: null });
    expect((await cli('entries', 'update', '60', '-n', 'x', '--scope', 'this')).exitCode).toBe(0);
    expect((await cli('entries', 'update', '50', '-n', 'x')).exitCode).toBe(0);

    // The same entry with the one field no contract names in another format still passes; a named one does not.
    api.on('GET /v1/lancamentos/60', offContract({ ...CONTRACT_INSTALLMENT, centro: '9' }));
    expect((await cli('entries', 'update', '60', '-n', 'x', '--scope', 'this')).exitCode).toBe(0);
    api.on('GET /v1/lancamentos/60', offContract({ ...CONTRACT_INSTALLMENT, lembrete: '0' }));
    expect((await cli('entries', 'update', '60', '-n', 'x', '--scope', 'this')).exitCode).toBe(1);
  });

  test('entries delete stops on a series link it cannot read, and only shows the rest as unknown', async () => {
    api.on('GET /v1/lancamentos/60', offContract({ ...CONTRACT_INSTALLMENT, agendaId: '99' }));
    const refused = await cli('entries', 'delete', '60', '--dangerously-skip-confirmation');
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain('agendaId: expected a number, received "99"');
    expect(writes()).toEqual([]);

    api.on('GET /v1/lancamentos/60', offContract({ ...CONTRACT_INSTALLMENT, valor: '-250' }));
    const deleted = await cli('entries', 'delete', '60', '--scope', 'this', '--dangerously-skip-confirmation');
    expect(deleted.exitCode).toBe(0);
    expect(deleted.stderr).toContain('valor: expected a number, received "-250"');
    expect(writes()).toEqual(['DELETE /v1/lancamentos/60']);
  });

  test('rules update checks the rule it sends, not the others', async () => {
    const other = { ...CONTRACT_RULE, id: 72, tags: null };
    api.on('GET /v1/regras', offContract([other, { ...CONTRACT_RULE, status: 1 }]));
    const refused = await cli('rules', 'update', '71', '--account', '204');
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain('[id=71].status: expected true/false, received 1');
    expect(writes()).toEqual([]);

    api.on('GET /v1/regras', offContract([other, CONTRACT_RULE]));
    const saved = await cli('rules', 'update', '71', '--inactive');
    expect(saved.exitCode).toBe(0);
    expect(mutations(api).map((request) => request.body)).toEqual([{ ...CONTRACT_RULE, status: false }]);
  });

  test('rules update names a rule without a readable id instead of saying the rule does not exist', async () => {
    api.on('GET /v1/regras', offContract([{ ...CONTRACT_RULE, id: 72 }, { ...CONTRACT_RULE, id: '71' }]));

    const result = await cli('rules', 'update', '71', '--inactive');

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('[1].id: expected a number, received "71"');
    expect(writes()).toEqual([]);
  });

  test('cards invoice close and reopen stop on what they would send', async () => {
    const invoice = { vencimento: '2026-01-16', fechamento: '2026-01-08', valor: -300, lancamentos: [] };
    api.on(`GET ${INVOICE}`, offContract({ ...invoice, pagamentosAgendados: '100' }));
    const close = await cli('cards', 'invoice', 'close', '-a', '202', '--dangerously-skip-confirmation');
    expect(close.exitCode).toBe(1);
    expect(close.stderr).toContain('pagamentosAgendados: expected a number, received "100"');

    api.on(`GET ${INVOICE}`, offContract({ ...invoice, id: 55, vencimento: 20260116 }));
    const reopen = await cli('cards', 'invoice', 'reopen', '-a', '202', '--month', '2026-01', '--dangerously-skip-confirmation');
    expect(reopen.exitCode).toBe(1);
    expect(reopen.stderr).toContain('vencimento: expected a YYYY-MM-DD date, received 20260116');
    expect(writes()).toEqual([]);
  });
});

describe('the first invoice of a card without a next due date', () => {
  test('entries create names the vencimento it cannot count from and saves nothing', async () => {
    api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items: [{ ...CREDIT_CARD_ACCOUNT, proximoVencimento: undefined }] });
    api.on('GET /v1/cartoes/202/primeiraFatura', offContract({ vencimento: '21/02/2026' }));

    const result = await cli('entries', 'create', '-a', '202', '-d', 'Voo', '-v', '10', '-c', '10', '-D', '2026-01-05');

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('vencimento: expected a YYYY-MM-DD date, received "21/02/2026"');
    expect(writes()).toEqual([]);

    // The shape of #266, the other way round: the body is not the object the CLI reads.
    api.on('GET /v1/cartoes/202/primeiraFatura', offContract('2026-02-21T00:00:00'));
    expect((await cli('cards', 'invoice', '-a', '202')).stderr).toContain('unexpected shape (GET /v1/cartoes/202/primeiraFatura)');
  });
});

describe('a read of an answer in another format', () => {
  test('entries show --json keeps stdout clean and answers "unknown", never null, false or empty', async () => {
    api.on('GET /v1/lancamentos/60', CONTRACT_INSTALLMENT);
    const expected = await cli('entries', 'show', '60', '--json');
    expect(expected.stderr).toBe('');
    expect(JSON.parse(expected.stdout)).toMatchObject({ value: -250, categoryId: 10, savingsGoalId: null });

    api.on('GET /v1/lancamentos/60', offContract({ ...CONTRACT_INSTALLMENT, valor: '-250', categoria: 'dez', parcela: 2, tags: null, dataEfetiva: 0, ndocumento: 7 }));

    const result = await cli('entries', 'show', '60', '--json');

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      id: 60, description: 'Curso Teste', date: '2026-01-10', value: 'unknown', type: 'expense', status: 'reconciled',
      accountId: 201, categoryId: 'unknown', installment: 'unknown', repetition: 'unknown', seriesId: 99,
      effectiveDate: 'unknown', competenceDate: '2026-01-10', transferAccountId: null, savingsGoalId: 'unknown',
      tagIds: 'unknown', notes: 'nota teste', documentNumber: 'unknown', savingsGoalName: 'unknown',
    });
    expect(result.stderr).toContain('the field shows as unknown');
    expect(result.stderr).toContain('categoria: expected a number, received "dez"');
  });

  test('entries show prints Unknown in the table and --raw prints what the API sent', async () => {
    const sent = { ...CONTRACT_INSTALLMENT, valor: '-250', conta: 'x', tipo: 'z', status: 'arquivado' };
    api.on('GET /v1/lancamentos/60', offContract(sent));

    const table = await cli('entries', 'show', '60');
    const raw = await cli('entries', 'show', '60', '--raw');

    expect(table.exitCode).toBe(0);
    for (const label of ['Value', 'Account', 'Type', 'Status']) expect(table.stdout).toMatch(new RegExp(`^ +${label}: Unknown$`, 'm'));
    expect(table.stdout).toContain('Repetition: Installment (2/6)');
    expect(JSON.parse(raw.stdout)).toEqual(sent);
  });

  test.each(['metaEconomia', 'metaEconomiaOrigem', 'metaEconomiaDestino'])('entries show answers an unknown goal when only %s is in another format', async (field) => {
    api.on('GET /v1/lancamentos/50', offContract({ ...CONTRACT_TRANSFER, [field]: '7' }));

    const result = await cli('entries', 'show', '50', '--json');

    expect(JSON.parse(result.stdout)).toMatchObject({ value: -300, savingsGoalId: 'unknown', savingsGoalName: 'unknown' });
    expect(result.stderr).toContain(`${field}: expected a number, received "7"`);
  });

  test('entries show keeps the goal of its own side when only the other side is in another format', async () => {
    api.on('GET /v1/metas/economia', SAVINGS_GOALS);
    api.on('GET /v1/lancamentos/50', offContract({ ...CONTRACT_TRANSFER, metaEconomiaOrigem: 8, metaEconomiaDestino: '7' }));

    const result = await cli('entries', 'show', '50', '--json');

    expect(JSON.parse(result.stdout)).toMatchObject({ savingsGoalId: 8, savingsGoalName: 'Meta Teste' });
    expect(result.stderr).toContain('metaEconomiaDestino: expected a number, received "7"');
  });

  test('entries show names a goal that is gone by its ID, and reads a zero transfer as an incoming one', async () => {
    api.on('GET /v1/metas/economia', SAVINGS_GOALS);
    api.on('GET /v1/lancamentos/50', { ...CONTRACT_TRANSFER, valor: 0, metaEconomiaOrigem: 8, metaEconomiaDestino: 999 });

    const json = await cli('entries', 'show', '50', '--json');
    const table = await cli('entries', 'show', '50');

    expect(JSON.parse(json.stdout)).toMatchObject({ savingsGoalId: 999, savingsGoalName: null });
    expect(table.stdout).toMatch(/^ +Savings goal: 999$/m);
  });

  test('entries list dates an entry without dataPrevista by its data', async () => {
    api.on('GET /v2/lancamentos', offContract({ ...entriesPage([]), list: [{ ...CONTRACT_INSTALLMENT, dataPrevista: null }] }));

    const result = await cli('entries', 'list', '--json');

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('"date": "2026-01-10"');
  });

  test('the tags are read only for an entry or a rule that has one, and a tag that is gone shows its ID', async () => {
    const tagReads = () => api.requests.filter((request) => request.path === '/v1/cadastros/tags').length;
    api.on('GET /v1/lancamentos/50', CONTRACT_TRANSFER);
    api.on('GET /v1/regras', [{ ...CONTRACT_RULE, tags: [], status: false }]);
    expect((await cli('entries', 'show', '50')).exitCode).toBe(0);
    const inactive = await cli('rules', 'list');
    expect(inactive.stdout).toContain('✗');
    expect(inactive.stdout).not.toContain('✓');
    expect(tagReads()).toBe(0);

    api.on('GET /v1/regras', [{ ...CONTRACT_RULE, tags: [501, 999] }]);
    const rules = JSON.parse((await cli('rules', 'list', '--json')).stdout);
    expect(rules[0].tagNames).toEqual([TAGS_RESPONSE[0]?.nome, '999']);
    expect(tagReads()).toBe(1);
  });

  test('rules list keeps every rule and marks what it cannot read', async () => {
    api.on('GET /v1/regras', offContract([
      { ...CONTRACT_RULE, status: 'sim', conta: '201', descricao: 5 },
      { ...CONTRACT_RULE, id: 72, tags: 'x', plastico: 'y', tipoLancamento: 'q' },
      { ...CONTRACT_RULE, id: 73 },
    ]));

    const json = await cli('rules', 'list', '--json');
    const table = await cli('rules', 'list');

    expect(json.exitCode).toBe(0);
    const rules = JSON.parse(json.stdout);
    // The rule whose tab is known comes first, then the others by description.
    expect(rules.map((rule: { id: number }) => rule.id)).toEqual([73, 72, 71]);
    expect(rules[2]).toMatchObject({ active: 'unknown', accountId: 'unknown', accountName: 'unknown', description: 'unknown', keywords: 'unknown', categoryId: 11 });
    expect(rules[1]).toMatchObject({ type: 'unknown', tagIds: 'unknown', tagNames: 'unknown', plasticId: 'unknown', plasticName: 'unknown', active: true });
    expect(json.stderr).toContain('[id=71].status: expected true/false, received "sim"');
    expect(table.exitCode).toBe(0);
    expect(table.stdout).toContain('Unknown');
  });

  test('an answer that is no record at all is an error, not an empty result', async () => {
    api.on('GET /v1/lancamentos/60', offContract([]));
    api.on('GET /v1/regras', offContract({ items: [] }));

    const entry = await cli('entries', 'show', '60');
    const update = await cli('entries', 'update', '60', '-n', 'x');
    const rules = await cli('rules', 'list');

    expect([entry.exitCode, update.exitCode, rules.exitCode]).toEqual([1, 1, 1]);
    expect(entry.stderr).toContain('unexpected shape (GET /v1/lancamentos/60)');
    expect(update.stderr).toContain('unexpected shape (GET /v1/lancamentos/60)');
    expect(rules.stderr).toContain('unexpected shape (GET /v1/regras)');
  });
});
