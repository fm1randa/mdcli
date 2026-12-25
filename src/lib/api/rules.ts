import type { Rule } from '../../types/index.js';
import { t } from '../i18n/index.js';
import { asRecord } from '../payload.js';
import type { Decoded } from '../unknown-value.js';
import { decodeToShow, decodeOrFail, flag, listOf, nullable, number, oneOf, optional, text, type Contract } from './contract.js';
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

async function fetchRuleRecords(): Promise<unknown[]> {
  const body = await request<unknown>('GET', '/v1/regras?paginate=false');
  if (!Array.isArray(body)) throw new Error(t('errorApiUnexpectedBody', RULES_CONTEXT));
  const records: unknown[] = body;
  return records;
}

/** Names the rule in a message: by its id, or by its place in the list without one. */
function whereIs(record: unknown, index: number): string {
  const id = asRecord(record)?.id;
  return typeof id === 'number' ? `[id=${id}].` : `[${index}].`;
}

/** Every fill rule to show; the web app reads them from /regras, outside /cadastros. */
export async function fetchRules(): Promise<Decoded<Rule>[]> {
  return (await fetchRuleRecords()).map((record, index) => decodeToShow(RULE_CONTRACT, record, RULES_CONTEXT, whereIs(record, index)));
}

/**
 * The rule with `id`, to save again; undefined when no rule has it. The other rules do not reach the
 * request, so their format does not stop it, unless one without a readable id could be the rule.
 */
export async function fetchRuleToUpdate(id: number): Promise<Rule | undefined> {
  const records = await fetchRuleRecords();
  const found = records.findIndex((record) => asRecord(record)?.id === id);
  const index = found >= 0 ? found : records.findIndex((record) => typeof asRecord(record)?.id !== 'number');
  return index < 0 ? undefined : decodeOrFail(RULE_CONTRACT, records[index], RULES_CONTEXT, whereIs(records[index], index));
}

/**
 * Saves a fill rule. The web app sends the whole rule, as it read it, with its
 * changes (regrasService.update, mdb.js; PUT captured in #450): not a partial
 * body. The answer is not read: the CLI reports the rule it sent.
 */
export async function updateRule(id: number, rule: Rule): Promise<void> {
  await request<unknown>('PUT', `/v1/regras/${id}`, rule);
}
