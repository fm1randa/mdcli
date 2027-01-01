import type { Rule } from '../../types/index.js';
import type { Decoded } from '../unknown-value.js';
import { decodeRecords, decodeRecordToUpdate, flag, listOf, nullable, number, oneOf, optional, text, type Contract } from './contract.js';
import { request } from './request.js';

const RULE_CONTRACT: Contract<Rule> = {
  id: number,
  nome: text,
  descricao: text,
  tipoLancamento: oneOf('d', 'r', 't'),
  status: flag,
  descricaoImportacao: flag,
  categoria: nullable(number),
  conta: nullable(number),
  tags: listOf(number),
  contaDestino: optional(nullable(number)),
  plastico: optional(nullable(number)),
};

const RULES_CONTEXT = 'GET /v1/regras';

const fetchRuleBody = (): Promise<unknown> => request('GET', '/v1/regras?paginate=false');

/** Every fill rule to show; the web app reads them from /regras, outside /cadastros. */
export async function fetchRules(): Promise<Decoded<Rule>[]> {
  return decodeRecords<object, Rule>({}, RULE_CONTRACT, await fetchRuleBody(), RULES_CONTEXT);
}

/** The rule with `id`, to save again; undefined when no rule has it. */
export async function fetchRuleToUpdate(id: number): Promise<Rule | undefined> {
  return decodeRecordToUpdate(RULE_CONTRACT, await fetchRuleBody(), id, RULES_CONTEXT);
}

/**
 * Saves a fill rule. The web app sends the whole rule, as it read it, with its
 * changes (regrasService.update, mdb.js; PUT captured in #450): not a partial
 * body. The answer is not read: the CLI reports the rule it sent.
 */
export async function updateRule(id: number, rule: Rule): Promise<void> {
  await request<unknown>('PUT', `/v1/regras/${id}`, rule);
}
