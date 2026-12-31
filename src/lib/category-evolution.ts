import type { ApiRegime, CategoryEvolutionSumRow } from '../types/index.js';
import { roundToCents } from '../utils/currency.js';
import { apiGet, loadSessionPreferences } from './api.js';
import { decodeOrFail, either, listOf, nullable, number, object, oneOf, optional, text, type Contract } from './api/contract.js';
import { addInterval } from './dates.js';
import { setEntriesPreferences } from './entries-preferences.js';
import { t } from './i18n/index.js';
import { idOrNull } from './payload.js';
import { rollUpCategories, summarize, totalRow } from './summary.js';

// The web's Evolução por Categoria report (RelatorioEvolucaoService and RelatorioEvolucaoDadosController,
// mdb.js 41877-42000 and 42280-42357): the server sums the entries, card purchases included, by category,
// month and type under the regime, and the screen adds each subcategory to its parent.

export interface EvolutionQuery {
  readonly startDate: string;
  readonly endDate: string;
  readonly regime: ApiRegime;
  /** The accounts asked for; undefined for every account, as the web's report without an account filter. */
  readonly accountIds?: readonly number[];
  readonly categoryIds?: readonly number[];
  readonly tagIds?: readonly number[];
  readonly status?: number;
  /** The tipoLancamento bits: expense 1, income 2. */
  readonly entryType: number;
  readonly repetition?: number;
}

interface MonthlyFigures {
  /** One value per month of the period, 0 without entries. */
  readonly months: Readonly<Record<string, number>>;
  /** The total over every month of the period, current and future ones included. */
  readonly average: number;
  readonly total: number;
}

/** The figures of a category include its subcategories; `own`, only its own entries. */
export interface EvolutionRow extends MonthlyFigures {
  readonly key: string;
  readonly label: string;
  readonly parent: string | null;
  readonly own: MonthlyFigures;
}

export interface EvolutionBlock {
  readonly rows: readonly EvolutionRow[];
  readonly total: MonthlyFigures;
}

export interface CategoryEvolution {
  readonly months: readonly string[];
  readonly income: EvolutionBlock;
  readonly expenses: EvolutionBlock;
}

/** The key of the row that holds the entries without a category, as in the summary by category. */
export const NO_CATEGORY_KEY = 'none';

const CONTEXT = 'GET /v2/lancamentos type=sum';
/** STATUS_PROJETADO (mdb.js 43971): the report counts pending and scheduled entries. */
const EVERY_STATUS = 15;

const id = optional(nullable(either(number, text)));
const SUM_ROW: Contract<CategoryEvolutionSumRow> = { categoria: id, categoriaPai: id, tipo: oneOf('d', 'r'), data: text, projetado: number };

/** The sum the web asks for, with the filters it encodes the same way (parseFiltros, mdb.js 43990-44072). */
async function fetchSums(query: EvolutionQuery): Promise<CategoryEvolutionSumRow[]> {
  const params = new URLSearchParams({
    type: 'sum',
    inicio: query.startDate,
    fim: query.endDate,
    regime: query.regime,
    status: String(query.status ?? EVERY_STATUS),
    tipoLancamento: String(query.entryType),
    sum: JSON.stringify({ groupBy: 'categoria', groupByData: 'month', groupByTipo: true }),
  });
  setEntriesPreferences(params, await loadSessionPreferences());
  if (query.accountIds) params.set('contas', JSON.stringify({ ids: query.accountIds }));
  if (query.categoryIds) params.set('categorias', JSON.stringify({ ids: query.categoryIds.map(String) }));
  if (query.tagIds) params.set('tags', JSON.stringify({ ids: query.tagIds.map(String) }));
  if (query.repetition !== undefined) params.set('tipoRepeticao', String(query.repetition));
  const body = await apiGet(`/v2/lancamentos?${params.toString()}`);
  return decodeOrFail<{ sum: CategoryEvolutionSumRow[] }>({ sum: listOf(object(SUM_ROW)) }, body, CONTEXT).sum;
}

function monthsOf(startDate: string, endDate: string): string[] {
  const first = `${startDate.slice(0, 7)}-01`;
  const months: string[] = [];
  for (let count = 0; ; count += 1) {
    const day = addInterval(first, count, 'M');
    if (day > endDate) return months;
    months.push(day.slice(0, 7));
  }
}

interface Sum {
  readonly categoryId: number | null;
  readonly parentId: number | null;
  readonly month: string;
  readonly value: number;
}

/** The web reads an ID of 0 as none. */
const categoryIdOf = (value: unknown): number | null => idOrNull(value) || null;

function buildBlock(sums: readonly Sum[], months: readonly string[], nameOf: (categoryId: number) => string): EvolutionBlock {
  const groupOf = (categoryId: number | null) =>
    categoryId === null ? { key: NO_CATEGORY_KEY, label: t('labelNoCategory') } : { key: String(categoryId), label: nameOf(categoryId) };
  const parents = new Map(sums.map(({ categoryId, parentId }) => [groupOf(categoryId).key, parentId === null ? null : groupOf(parentId)]));
  const rollUp = (own: readonly Sum[]) => {
    const rows = summarize(own, ({ categoryId }) => groupOf(categoryId));
    return { rows: rollUpCategories(rows, ({ key }) => parents.get(key) ?? null), total: totalRow(rows).net };
  };
  const period = rollUp(sums);
  const byMonth = months.map((month) => {
    const { rows, total } = rollUp(sums.filter((sum) => sum.month === month));
    return { month, rows: new Map(rows.map((row) => [row.key, row])), total };
  });
  type Month = (typeof byMonth)[number];
  const figures = (total: number, valueOf: (month: Month) => number): MonthlyFigures => ({
    months: Object.fromEntries(byMonth.map((month) => [month.month, valueOf(month)])),
    average: roundToCents(total / months.length),
    total,
  });
  return {
    rows: period.rows.map(({ key, label, parent, net, own }) => ({
      key,
      label,
      parent,
      ...figures(net, ({ rows }) => rows.get(key)?.net ?? 0),
      own: figures(own.net, ({ rows }) => rows.get(key)?.own.net ?? 0),
    })),
    total: figures(period.total, ({ total }) => total),
  };
}

export async function loadCategoryEvolution(
  query: EvolutionQuery,
  excluded: ReadonlySet<number>,
  nameOf: (categoryId: number) => string,
): Promise<CategoryEvolution> {
  const months = monthsOf(query.startDate, query.endDate);
  const sums: Record<CategoryEvolutionSumRow['tipo'], Sum[]> = { d: [], r: [] };
  for (const { categoria, categoriaPai, tipo, data, projetado } of await fetchSums(query)) {
    // A month outside the period would vanish from the columns and still weigh on the total.
    if (!months.includes(data)) throw new Error(t('errorApiUnexpectedBody', CONTEXT));
    const categoryId = categoryIdOf(categoria);
    if (categoryId !== null && excluded.has(categoryId)) continue;
    sums[tipo].push({ categoryId, parentId: categoryIdOf(categoriaPai), month: data, value: projetado });
  }
  return { months, income: buildBlock(sums.r, months, nameOf), expenses: buildBlock(sums.d, months, nameOf) };
}
