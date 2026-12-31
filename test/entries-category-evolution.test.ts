import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { CategoryEvolutionSumRow } from '../src/types/index.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, category, sessionWithUsage } from './fixtures.js';
import { createHome, MANUAL_AUTH, offContract, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';

// #543: the web's Evolução por Categoria (mdb.js 41877-42000, 42280-42357) reads GET /v2/lancamentos
// type=sum by category, month and type, and divides each total by the months of the period.

let api: MockApi;
let home: TestHome;

const QUARTER = ['--from', '2026-09-01', '--to', '2026-11-30'];

// 10 has an own value and the subcategories 11 and 12; 13 only shows through its subcategory 14.
const SUMS: CategoryEvolutionSumRow[] = [
  { categoria: 10, categoriaPai: 0, tipo: 'd', data: '2026-09', projetado: -100 },
  { categoria: 11, categoriaPai: 10, tipo: 'd', data: '2026-09', projetado: -30.1 },
  { categoria: 11, categoriaPai: 10, tipo: 'd', data: '2026-11', projetado: -20.2 },
  { categoria: 12, categoriaPai: 10, tipo: 'd', data: '2026-11', projetado: -60 },
  { categoria: 14, categoriaPai: 13, tipo: 'd', data: '2026-10', projetado: -9 },
  { categoria: 0, categoriaPai: null, tipo: 'd', data: '2026-10', projetado: -6 },
  { categoria: 20, tipo: 'r', data: '2026-09', projetado: 1000 },
  { categoria: 20, tipo: 'r', data: '2026-10', projetado: 1000 },
  // Income stored with a negative value stays income: the block comes from the type, not from the sign.
  { categoria: 11, categoriaPai: 10, tipo: 'r', data: '2026-10', projetado: -5 },
];

const sumReads = () => api.requests.filter((request) => request.path === '/v2/lancamentos');
const query = (name: string) => sumReads()[0]?.query.get(name) ?? null;
const cli = (...args: string[]) => runCli(['entries', 'summary', '--by', 'category-month', ...args], { home, api });

async function report(...args: string[]) {
  const result = await cli(...args, '--json');
  expect(result.stderr).toBe('');
  expect(result.exitCode).toBe(0);
  return JSON.parse(result.stdout);
}

/** The cells of each table row, without borders and no-break spaces. */
const cells = (stdout: string): string[][] =>
  stdout
    .split('\n')
    .filter((line) => line.startsWith('│'))
    .map((line) => line.replaceAll('\u00a0', ' ').split('│').slice(1, -1).map((cell) => cell.trimEnd()));

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
  api.on('GET /v1/cadastros/categorias', {
    ...CATEGORIES_RESPONSE,
    items: [
      ...CATEGORIES_RESPONSE.items,
      category(12, 'Alimentação/Feira', 'd', { pai: 10 }),
      category(13, 'Casa', 'd'),
      category(14, 'Casa/Luz', 'd', { pai: 13 }),
    ],
  });
  api.on('GET /v1/frontend/sessao', sessionWithUsage({ visaoCompetencia: true }));
  api.on('GET /v2/lancamentos', { sum: SUMS });
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

describe('entries summary --by category-month', () => {
  test('sums the subcategories into the parent, keeps its own value apart and counts each entry once in the total', async () => {
    const { expenses, ...rest } = await report(...QUARTER);

    expect(rest).toMatchObject({ groupBy: 'category-month', regime: 'cash', from: '2026-09-01', to: '2026-11-30', months: ['2026-09', '2026-10', '2026-11'] });
    expect(expenses.rows[0]).toEqual({
      key: '10', label: 'Alimentação', parent: null,
      months: { '2026-09': -130.1, '2026-10': 0, '2026-11': -80.2 }, average: -70.1, total: -210.3,
      own: { months: { '2026-09': -100, '2026-10': 0, '2026-11': 0 }, average: -33.33, total: -100 },
    });
    expect(expenses.rows.map((row: { key: string; parent: string | null; total: number; own: { total: number } }) => [row.key, row.parent, row.total, row.own.total])).toEqual([
      ['10', null, -210.3, -100],
      ['12', '10', -60, -60],
      ['11', '10', -50.3, -50.3],
      ['13', null, -9, 0],
      ['14', '13', -9, -9],
      ['none', null, -6, -6],
    ]);
    expect(expenses.total).toEqual({ months: { '2026-09': -130.1, '2026-10': -15, '2026-11': -80.2 }, average: -75.1, total: -225.3 });
  });

  test('the block comes from the entry type, and a month without entries weighs on the average', async () => {
    const { income } = await report(...QUARTER);

    expect(income.rows.map((row: { key: string; total: number }) => [row.key, row.total])).toEqual([['10', -5], ['11', -5], ['20', 2000]]);
    expect(income.rows[2]).toMatchObject({ months: { '2026-09': 1000, '2026-10': 1000, '2026-11': 0 }, average: 666.67 });
    expect(income.total).toMatchObject({ average: 665, total: 1995 });
  });

  test('sends the sum the web sends: every account, income and expenses, every status, cash', async () => {
    await report(...QUARTER);

    expect(sumReads()).toHaveLength(1);
    expect(query('type')).toBe('sum');
    expect(JSON.parse(query('sum') ?? '')).toEqual({ groupBy: 'categoria', groupByData: 'month', groupByTipo: true });
    expect([query('inicio'), query('fim'), query('regime'), query('status'), query('tipoLancamento')]).toEqual(['2026-09-01', '2026-11-30', 'ca', '15', '3']);
    expect([query('contas'), query('categorias'), query('tags'), query('tipoRepeticao'), query('finalidade')]).toEqual([null, null, null, null, null]);
    expect(query('moeda')).not.toBeNull();
  });

  test('sends the account, category, tag, status, type, repetition and regime filters', async () => {
    api.on('GET /v1/cadastros/tags', [{ id: 501, nome: 'Trabalho', status: true, cor: '00FF00' }]);

    const { regime } = await report(
      ...QUARTER, '-a', '201,202', '-c', '10', '-g', '501', '-s', 'confirmed,reconciled', '-T', 'expense,transfer-out', '-R', 'installment', '--regime', 'accrual', '--no-invoices'
    );

    expect(regime).toBe('accrual');
    expect([query('contas'), query('categorias'), query('tags')].map((value) => JSON.parse(value ?? ''))).toEqual([{ ids: [201, 202] }, { ids: ['10'] }, { ids: ['501'] }]);
    expect([query('regime'), query('status'), query('tipoLancamento'), query('tipoRepeticao')]).toEqual(['co', '6', '1', '2']);
  });

  test('--exclude-category leaves out the category and its subcategories', async () => {
    const { expenses, income } = await report(...QUARTER, '-x', '10');

    expect(expenses.rows.map((row: { key: string }) => row.key)).toEqual(['13', '14', 'none']);
    expect(expenses.total.total).toBe(-15);
    expect(income.total.total).toBe(2000);
  });

  test.each([
    { given: 'nothing', args: [], from: '2025-08-01', to: '2026-07-31', today: '2026-07-15', months: 12 },
    { given: 'only --to', args: ['--to', '2027-02-10'], from: '2026-03-01', to: '2027-02-10', today: '2026-07-15', months: 12 },
    { given: 'only --from', args: ['--from', '2026-05-20'], from: '2026-05-20', to: '2026-07-31', today: '2026-07-15', months: 3 },
    { given: 'a --to on the first day of a month', args: ['--from', '2026-05-20', '--to', '2026-07-01'], from: '2026-05-20', to: '2026-07-01', today: '2026-07-15', months: 3 },
  ])('the period with $given', async ({ args, from, to, today, months }) => {
    api.on('GET /v2/lancamentos', { sum: [] });

    const result = await runCli(['entries', 'summary', '--by', 'category-month', ...args, '--json'], { home, api, extraEnv: { MDCLI_TODAY: today } });

    const body = JSON.parse(result.stdout);
    expect([body.from, body.to, body.months.length, body.months[0]]).toEqual([from, to, months, from.slice(0, 7)]);
    expect([query('inicio'), query('fim')]).toEqual([from, to]);
  });

  test('--csv carries the IDs, the months, and the own values', async () => {
    const result = await cli(...QUARTER, '--csv');

    expect(result.exitCode).toBe(0);
    const lines = result.stdout.trimEnd().split('\r\n');
    expect(lines[0]).toBe(
      'type,category_id,category,parent_id,parent,2026-09,2026-10,2026-11,average,total,own_2026-09,own_2026-10,own_2026-11,own_average,own_total'
    );
    expect(lines).toContain('expense,10,Alimentação,,,-130.1,0,-80.2,-70.1,-210.3,-100,0,0,-33.33,-100');
    expect(lines).toContain('expense,12,Alimentação/Feira,10,Alimentação,0,0,-60,-20,-60,0,0,-60,-20,-60');
    expect(lines).toContain('expense,,(no category),,,0,-6,0,-2,-6,0,-6,0,-2,-6');
    expect(lines).toContain('income,,Total,,,1000,995,0,665,1995,1000,995,0,665,1995');
    expect(lines.at(-1)).toBe('expense,,Total,,,-130.1,-15,-80.2,-75.1,-225.3,-130.1,-15,-80.2,-75.1,-225.3');
  });

  test('the table indents the subcategories, shows the own value of a parent that has one, and states the average rule', async () => {
    const result = await cli(...QUARTER);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Summary by category and month | 2026-09-01 to 2026-11-30 | cash view');
    expect(result.stdout).toContain('Average = Total ÷ 3 months of the period');
    const rows = cells(result.stdout);
    expect(rows.filter(([label]) => label?.trim() === 'Income' || label?.trim() === 'Expenses')).toEqual([
      [' Income', ' 2026-09', ' 2026-10', ' 2026-11', ' Average', ' Total'],
      [' Expenses', ' 2026-09', ' 2026-10', ' 2026-11', ' Average', ' Total'],
    ]);
    const expenses = rows.slice(rows.findIndex(([label]) => label === ' Expenses') + 1);
    expect(expenses.map(([label]) => label)).toEqual([
      ' Alimentação', '   Alimentação (own value)', '   Alimentação/Feira', '   Alimentação/Mercado', ' Casa', '   Casa/Luz', ' (no category)', ' Total',
    ]);
    expect(expenses[0]).toEqual([' Alimentação', ' -R$ 130,10', ' R$ 0,00', ' -R$ 80,20', ' -R$ 70,10', ' -R$ 210,30']);
    expect(expenses[1]).toEqual(['   Alimentação (own value)', ' -R$ 100,00', ' R$ 0,00', ' R$ 0,00', ' -R$ 33,33', ' -R$ 100,00']);
  });

  test('an average that rounds to zero is not printed with a minus sign', async () => {
    api.on('GET /v2/lancamentos', { sum: [{ categoria: 20, tipo: 'd', data: '2026-09', projetado: -0.01 }] });

    const result = await cli(...QUARTER);

    expect(result.stdout.replaceAll('\u00a0', ' ')).toContain('-R$ 0,01');
    expect(result.stdout.replaceAll('\u00a0', ' ')).not.toContain('-R$ 0,00');
  });

  test.each([
    { flag: '--keywords', args: ['--keywords', 'mercado'] },
    { flag: '--value', args: ['--value', '10'] },
    { flag: '--include-transfers', args: ['--include-transfers'] },
    { flag: '--type', args: ['--type', 'transfer-in'] },
  ])('refuses $flag, which the web report does not have, before reading any entry', async ({ flag, args }) => {
    const result = await cli(...QUARTER, ...args);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain(`${flag} does not apply to --by category-month`);
    expect(sumReads()).toEqual([]);
  });

  test('refuses a reversed period', async () => {
    const result = await cli('--from', '2026-11-01', '--to', '2026-10-31');

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('--from 2026-11-01 is after --to 2026-10-31');
  });

  test('an invalid --to is the date the error names', async () => {
    const result = await cli('--to', 'hoje');

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('--to');
    expect(result.output).toContain('hoje');
    expect(result.output).not.toContain('--from');
  });

  test.each([
    { to: '2026-09-30', note: 'Média = Total ÷ 1 mês do período' },
    { to: '2026-10-31', note: 'Média = Total ÷ 2 meses do período' },
  ])('the pt-BR note: $note', async ({ to, note }) => {
    api.on('GET /v2/lancamentos', { sum: [] });

    const result = await runCli(['entries', 'summary', '--by', 'category-month', '--from', '2026-09-01', '--to', to], { home, api, extraEnv: { MDCLI_LANG: 'pt-BR' } });

    expect(result.stdout).toContain(note);
  });

  test('a month outside the period or a field in another format fails instead of giving a wrong total', async () => {
    api.on('GET /v2/lancamentos', { sum: [{ categoria: 10, tipo: 'd', data: '2026-12', projetado: -1 }] });
    const outside = await cli(...QUARTER, '--json');
    api.on('GET /v2/lancamentos', offContract({ sum: [{ categoria: 10, tipo: 'd', data: '2026-09', projetado: '-1' }] }));
    const wrongType = await cli(...QUARTER, '--json');

    expect([outside.exitCode, wrongType.exitCode]).toEqual([1, 1]);
    expect(outside.output).toContain('GET /v2/lancamentos type=sum');
    expect(wrongType.output).toContain('sum[0].projetado');
  });

  test('--help states the average rule', async () => {
    const result = await runCli(['entries', 'summary', '--help'], { home, api });

    expect(result.stdout).toContain('Average = Total divided by every month of the period');
  });

  // #545: this report counts every account, the other groupings only the active ones.
  test.each([
    ['en', 'The other --by values count only the active accounts, so their total can differ from this one'],
    ['pt-BR', 'Os outros --by somam só as contas ativas, então o total deles pode ser diferente deste'],
  ])('--help in %s warns that the other --by values count only the active accounts', async (lang, warning) => {
    const result = await runCli(['--lang', lang, 'entries', 'summary', '--help'], { home, api });

    expect(result.stdout.replace(/\s+/g, ' ')).toContain(warning);
  });
});
