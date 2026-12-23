/** Budget kind code on a budget row. Category records use d|r|t. Budget rows use d|r|i. */
export type BudgetKindCode = 'd' | 'r' | 'i';

/**
 * One row of GET /v2/lancamentos/metasorcamento. No `categoria` means the
 * general goal of `tipo`. `categoriaPai` means a subcategory of that parent.
 * Signs and the remaining/surplus split are the API's.
 */
export interface BudgetGoalRow {
  meta: number | null;
  residuo: number;
  confirmado: number;
  projetado: number;
  realizarc: number;
  realizarp: number;
  excedentec: number;
  excedentep: number;
  categoria?: number | null;
  categoriaPai?: number | null;
  /** `d`, `r` or `i`. Any other code is ignored. */
  tipo: string;
}

/**
 * POST /v1/metas/orcamento. The web save posts `{ metas }`
 * (mdb.js `a.post("/metas/orcamento", { metas: u })`). Removing a goal is
 * `meta: 0`. `sobreescrever` is true only when a repeat overwrites later months.
 */
interface BudgetGoalSaveLine {
  readonly meta: number;
  readonly categoria: number;
  readonly tipo: 'd' | 'r';
  /** Month starts, `YYYY-MM-01`, one per month in the write. */
  readonly datas: readonly string[];
  readonly sobreescrever: boolean;
}

export interface BudgetGoalSave {
  readonly metas: readonly BudgetGoalSaveLine[];
}
