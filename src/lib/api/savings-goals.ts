import type { SavingsGoal } from '../../types/index.js';
import { readUnchecked } from './unchecked-answers.js';

/** GET /v1/metas/economia: every savings goal, active or not, as a plain array. */
export async function fetchSavingsGoals(): Promise<SavingsGoal[]> {
  return readUnchecked('/v1/metas/economia');
}
