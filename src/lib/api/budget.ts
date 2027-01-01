import type { BudgetGoalRow, BudgetGoalSave } from '../../types/budget.js';
import { decodeOrFail, decodeRecords, nullable, number, optional, text, type Contract } from './contract.js';
import { apiPost, request } from './request.js';

const CONTEXT = 'GET /v2/lancamentos/metasorcamento';

type RowPlace = Pick<BudgetGoalRow, 'tipo' | 'categoria' | 'categoriaPai'> & { meta?: number | null };
type RowFigures = Pick<BudgetGoalRow, 'confirmado' | 'projetado' | 'realizarc' | 'realizarp' | 'excedentec' | 'excedentep'>;
/** A row with a goal: the only ones the report shows. */
export type ReadBudgetGoal = Omit<RowPlace, 'meta'> & { meta: number } & RowFigures;

const ROW_PLACE: Contract<RowPlace> = { tipo: text, categoria: optional(nullable(number)), categoriaPai: optional(nullable(number)), meta: optional(nullable(number)) };
const ROW_FIGURES: Contract<RowFigures> = {
  confirmado: number, projetado: number, realizarc: number, realizarp: number, excedentec: number, excedentep: number,
};

/** The budget rows with a goal. The report adds every figure up, so one in another format stops it; a row without a goal needs none. */
export async function fetchBudgetGoals(query: URLSearchParams): Promise<ReadBudgetGoal[]> {
  const rows = decodeRecords(ROW_PLACE, {}, await request('GET', `/v2/lancamentos/metasorcamento?${query.toString()}`), CONTEXT);
  return rows.flatMap((row) =>
    row.meta ? [{ ...row, meta: row.meta, ...decodeOrFail(ROW_FIGURES, row, CONTEXT, `[tipo=${row.tipo}, categoria=${row.categoria ?? '-'}].`) }] : []);
}

/** POST /v1/metas/orcamento. The success body is unused; the next `mdcli budget` is the check. */
export async function saveBudgetGoals(payload: BudgetGoalSave): Promise<unknown> {
  return apiPost<unknown>('/v1/metas/orcamento', payload);
}
