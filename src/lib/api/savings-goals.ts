import type { SavingsGoal } from '../../types/index.js';
import { date, decodeOrFail, decodeRecords, decodeValue, flag, listOf, nullable, number, object, optional, text, type Contract } from './contract.js';
import { STATEMENT_COUNTED, STATEMENT_SHOWN, type ReadEntry } from './entry-contract.js';
import { request } from './request.js';

/** What finds and names a goal. The figures wait for the goal a command computes: `goalToCompute`. */
export type ReadSavingsGoal = Pick<SavingsGoal, 'id' | 'descricao' | 'status'>;

const GOAL_FOUND: Contract<ReadSavingsGoal> = { id: number, descricao: text, status: flag };
const GOAL_CONTRACT: Contract<SavingsGoal> = {
  ...GOAL_FOUND,
  contas: listOf(object({ conta: number, saldo: optional(number), saldoInicial: optional(number) })),
  valor: optional(number),
  data: optional(date),
  taxa: optional(number),
  saldo: optional(number),
  saldoInicial: optional(number),
  dataSaldoInicial: optional(date),
  dataSaldo: optional(nullable(date)),
};
const GOALS_CONTEXT = 'GET /v1/metas/economia';

/** GET /v1/metas/economia: every savings goal, active or not, as a plain array. */
export async function fetchSavingsGoals(): Promise<ReadSavingsGoal[]> {
  return decodeRecords<ReadSavingsGoal, object>(GOAL_FOUND, {}, await request('GET', '/v1/metas/economia'), GOALS_CONTEXT);
}

/** A goal of `fetchSavingsGoals`, whole: a write or a sum is built from it, so one field in another format stops the command. */
export function goalToCompute(goal: ReadSavingsGoal): SavingsGoal {
  return decodeOrFail(GOAL_CONTRACT, goal, GOALS_CONTEXT, `[id=${goal.id}].`);
}

/** The entries of a goal between two dates. */
export async function fetchGoalEntries(id: number, start: string, end: string): Promise<ReadEntry[]> {
  const query = new URLSearchParams({ inicio: start, fim: end });
  const body = await request('GET', `/v1/metas/economia/${id}/lancamentos?${query.toString()}`);
  return decodeRecords(STATEMENT_COUNTED, STATEMENT_SHOWN, body, `GET /v1/metas/economia/${id}/lancamentos`);
}

/** The balance of a goal at the end of `day`. */
export async function fetchGoalBalance(id: number, day: string): Promise<number> {
  const query = new URLSearchParams({ data: day });
  return decodeValue(number, await request('GET', `/v1/metas/economia/${id}/saldo?${query.toString()}`), `GET /v1/metas/economia/${id}/saldo`, 'saldo');
}
