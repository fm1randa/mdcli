import type { Rule, RulesResponse } from '../../types/index.js';
import { request } from './request.js';

/** Every fill rule; the web app reads them from /regras, outside /cadastros. */
export async function fetchRules(): Promise<RulesResponse> {
  return request<RulesResponse>('GET', '/v1/regras?paginate=false');
}

/**
 * Saves a fill rule. The web app sends the whole rule, as it read it, with its
 * changes (regrasService.update, mdb.js; PUT captured in #450): not a partial
 * body. The answer is not read: the CLI reports the rule it sent.
 */
export async function updateRule(id: number, rule: Rule): Promise<void> {
  await request<unknown>('PUT', `/v1/regras/${id}`, rule);
}
