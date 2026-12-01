import type { RulesResponse } from '../../types/index.js';
import { request } from './request.js';

/** Every fill rule; the web app reads them from /regras, outside /cadastros. */
export async function fetchRules(): Promise<RulesResponse> {
  return request<RulesResponse>('GET', '/v1/regras?paginate=false');
}
