import type { Account, CashFlowBalanceRow, CashFlowMovementRow } from '../types/index.js';
import { roundToCents } from '../utils/currency.js';
import { accountRestriction, holdsMoney, isInWebView } from './account-balances.js';
import { apiGet, fetchAccounts, fetchWebConfig, loadSessionPreferences } from './api.js';
import { decodeOrFail, either, listOf, nullable, number, object, optional, text, type Contract } from './api/contract.js';
import { addInterval, calendarDay, type DateRange } from './dates.js';
import { t } from './i18n/index.js';
import { idOrNull } from './payload.js';
import { loadUsageSettings, settingOn } from './usage-settings.js';

// The web's Fluxo de caixa report (caixaFluxoService and relatoriosDatasource.v2.fluxocaixa,
// mdb.js 3869-3915 and 44187-44503): the server sums the entries of each account, scheduled ones and
// projected invoices included, and the screen adds up the accounts it shows.

const GROUPINGS = ['day', 'month', 'year'] as const;

export type CashFlowGrouping = (typeof GROUPINGS)[number];

export function parseCashFlowGrouping(input: string): CashFlowGrouping | undefined {
  return GROUPINGS.find((grouping) => grouping === input);
}

/** The grouping the web picks for a period (getVisao, mdb.js 4001-4007): days under a month, years from 24 months on. */
export function defaultGrouping({ start, end }: DateRange): CashFlowGrouping {
  if (end < addInterval(start, 1, 'M')) return 'day';
  return end < addInterval(start, 24, 'M') ? 'month' : 'year';
}

export interface CashFlowQuery {
  readonly period: DateRange;
  readonly by: CashFlowGrouping;
  /** Count overdue entries nobody confirmed; the web's report leaves them out by default. */
  readonly pending: boolean;
}

interface CashFlowTotals {
  /** Positive. */
  readonly income: number;
  /** Negative. */
  readonly expenses: number;
  readonly net: number;
}

interface CashFlowRow extends CashFlowTotals {
  /** `YYYY-MM-DD`, `YYYY-MM` or `YYYY`. */
  readonly key: string;
  /** The accumulated balance at the end of the period. */
  readonly balance: number;
}

/** The report `--json` prints. */
export interface CashFlowReport extends CashFlowQuery {
  /** The accounts' balance on the day before the period. */
  readonly openingBalance: number;
  readonly rows: readonly CashFlowRow[];
  readonly total: CashFlowTotals;
  readonly closingBalance: number;
}

/** contasService's Nr (mdb.js 4153): the account types of the payable and receivable accounts. */
const PAYABLE_RECEIVABLE_TYPES = [5, 50];
/** The "Considerar saldo" of an account whose money is available now. */
const AVAILABLE = 1;

/** The accounts the report adds up: carregarContasCaixa and carregarContasPagarReceber (mdb.js 4381-4410). */
function isCashAccount(account: Account): boolean {
  return (holdsMoney(account) && account.liquidez === AVAILABLE) || PAYABLE_RECEIVABLE_TYPES.includes(account.tipoNovo);
}

const PATH = '/v2/lancamentos/relatorios/fluxo_caixa';
const CONTEXT = `GET ${PATH}`;
/** STATUS_PROJETADO, and the same without STATUS_PENDENTE (mdb.js 43968-43972). */
const STATUS = { withPending: '15', withoutPending: '14' };

const BALANCE_ROW: Contract<CashFlowBalanceRow> = { conta: either(number, text), projetado: number };
const MOVEMENT_ROW: Contract<CashFlowMovementRow> = { ...BALANCE_ROW, data: text, tipo: optional(nullable(text)) };

async function fetchSum<Row>(row: Contract<Row>, params: Record<string, string>, config: Record<string, unknown>): Promise<Row[]> {
  const query = new URLSearchParams({ ...params, config: JSON.stringify(config) });
  const body = await apiGet<unknown>(`${PATH}?${query.toString()}`);
  return decodeOrFail<{ sum: Row[] }>({ sum: listOf(object(row)) }, body, CONTEXT).sum;
}

const KEY_LENGTH: Record<CashFlowGrouping, number> = { day: 10, month: 7, year: 4 };
const STEP = { day: 'd', month: 'M', year: 'y' } as const satisfies Record<CashFlowGrouping, string>;

function periodKeys({ period, by }: CashFlowQuery): string[] {
  const keyOf = (date: string): string => date.slice(0, KEY_LENGTH[by]);
  const last = keyOf(period.end);
  const keys: string[] = [];
  for (let count = 0; ; count += 1) {
    const key = keyOf(addInterval(period.start, count, STEP[by]));
    if (key > last) return keys;
    keys.push(key);
  }
}

/** A row's period; the server may answer `YYYY` or `YYYY-MM` for the first day of it (J, mdb.js 44216). */
function movementKey(data: string, by: CashFlowGrouping): string {
  const day = calendarDay(`${data}-01-01`);
  if (day === null) throw new Error(t('errorApiUnexpectedBody', CONTEXT));
  return day.slice(0, KEY_LENGTH[by]);
}

const isOutflow = (tipo: string): boolean => tipo === 'd' || tipo === 'ts';

function totalsOf(rows: readonly CashFlowMovementRow[]): CashFlowTotals {
  let income = 0;
  let expenses = 0;
  let net = 0;
  for (const { tipo, projetado } of rows) {
    net += projetado;
    // The web counts a row without a type only in the result (mdb.js 44307-44314).
    if (!tipo) continue;
    if (isOutflow(tipo)) expenses += projetado;
    else income += projetado;
  }
  return { income: cents(income), expenses: cents(expenses), net: cents(net) };
}

/** Whole cents, where a rest such as -2.7e-17 is 0 and not the -0 that prints as "-R$ 0,00". */
function cents(value: number): number {
  const rounded = roundToCents(value);
  return rounded === 0 ? 0 : rounded;
}

export async function loadCashFlow(query: CashFlowQuery): Promise<CashFlowReport> {
  const { period, by } = query;
  const { items: accounts } = await fetchAccounts();
  const [{ moeda }, config, settings] = await Promise.all([loadSessionPreferences(Promise.resolve(accounts)), fetchWebConfig(), loadUsageSettings()]);
  const residual = settingOn(settings, 'residuo');
  const restricted = accountRestriction(config);
  const shown = new Set(accounts.filter((a) => isCashAccount(a) && isInWebView(a, moeda, restricted)).map((a) => a.id));
  const isShown = ({ conta }: CashFlowBalanceRow): boolean => {
    if (conta === 'residuo') return residual;
    const id = idOrNull(conta);
    return id !== null && shown.has(id);
  };

  const params = {
    ...(moeda !== undefined && { moeda: String(moeda) }),
    status: query.pending ? STATUS.withPending : STATUS.withoutPending,
    residuo: String(residual),
    finalidade: '1',
    pagarReceber: 'true',
  };
  const [opening, movements] = await Promise.all([
    fetchSum(BALANCE_ROW, { ...params, fim: addInterval(period.start, -1, 'd') }, { groupBy: 'conta' }),
    fetchSum(
      MOVEMENT_ROW,
      { ...params, inicio: period.start, fim: period.end, transferenciasIntracaixa: 'true' },
      { groupBy: 'conta', groupByData: by, groupByTipo: true }
    ),
  ]);

  const counted = movements.filter(isShown);
  const byKey = Map.groupBy(counted, (row) => movementKey(row.data, by));
  const openingBalance = cents(opening.filter(isShown).reduce((sum, row) => sum + row.projetado, 0));
  let balance = openingBalance;
  const rows = periodKeys(query).map((key): CashFlowRow => {
    const totals = totalsOf(byKey.get(key) ?? []);
    balance = cents(balance + totals.net);
    return { key, ...totals, balance };
  });
  return { ...query, openingBalance, rows, total: totalsOf(counted), closingBalance: balance };
}
