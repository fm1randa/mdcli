import chalk from 'chalk';
import { logger } from '../utils/logger.js';
import { exitWithError } from '../utils/action.js';
import { fetchPlastics, fetchRules, updateRule } from '../lib/api.js';
import { describeRule } from '../lib/rules.js';
import { resolveReferenceOrThrow } from '../lib/reference.js';
import { t } from '../lib/i18n/index.js';
import { parseId } from '../utils/parse.js';
import type { Rule } from '../types/index.js';

export interface UpdateRuleOptions {
  account?: string;
  keyword?: string[];
  active?: boolean;
  inactive?: boolean;
  json?: boolean;
}

/** The web edit form refuses a nome of 1000 characters or more (validarKeywords, mdb.js). */
const NOME_LIMIT = 1000;

/** Collects a repeated --keyword. */
export function collectKeyword(value: string, previous: string[] = []): string[] {
  return [...previous, value];
}

/**
 * nome as the web edit form saves it: the keywords joined by a comma, no spaces (mdb.js, `m`). A comma
 * inside a keyword would split it into two on the next read, so it is refused, as is an empty one.
 */
function keywordsNome(keywords: string[]): string {
  const trimmed = keywords.map((keyword) => keyword.trim());
  for (const keyword of trimmed) {
    if (keyword === '') exitWithError(t('errorRuleKeywordEmpty'));
    if (keyword.includes(',')) exitWithError(t('errorRuleKeywordComma', keyword));
  }
  const nome = trimmed.join(',');
  if (nome.length >= NOME_LIMIT) exitWithError(t('errorRuleKeywordsTooLong', NOME_LIMIT));
  return nome;
}

/**
 * The account and plastic after --account. The web edit form drops the plastic when the account is not
 * the card the plastic belongs to (mdb.js, the `vm.regra.conta` watch and `ok`).
 */
async function moveRule(rule: Rule, input: string): Promise<Pick<Rule, 'conta' | 'plastico'>> {
  const account = await resolveReferenceOrThrow('accounts', input, 'write');
  if (rule.plastico == null) return { conta: account.id, plastico: rule.plastico };
  const plastic = (await fetchPlastics()).find((p) => p.id === rule.plastico);
  return { conta: account.id, plastico: plastic?.conta === account.id ? rule.plastico : null };
}

/** The status after --active or --inactive, the web list's toggle (mdb.js, toggleStatus). */
function statusOf(rule: Rule, options: UpdateRuleOptions): boolean {
  if (options.active) return true;
  if (options.inactive) return false;
  return rule.status;
}

/**
 * `rules update`: reads the rule, merges the flags into it and sends the whole rule back, as the web
 * app does (#450). Fields the CLI does not know ride along untouched.
 */
export async function updateRuleAction(id: string, options: UpdateRuleOptions): Promise<void> {
  const ruleId = parseId(id);
  if (ruleId === undefined) exitWithError(t('errorInvalidRuleId'));
  if (options.account === undefined && options.keyword === undefined && !options.active && !options.inactive) {
    exitWithError(t('errorRuleNoChanges'));
  }
  if (options.active && options.inactive) exitWithError(t('errorActiveInactiveTogether'));
  const nome = options.keyword === undefined ? undefined : keywordsNome(options.keyword);

  const existing = (await fetchRules()).find((rule) => rule.id === ruleId);
  if (!existing) exitWithError(t('errorRuleNotFound', ruleId));

  const moved = options.account === undefined ? {} : await moveRule(existing, options.account);
  const rule: Rule = { ...existing, ...moved, nome: nome ?? existing.nome, status: statusOf(existing, options) };
  await updateRule(ruleId, rule);

  const described = await describeRule(rule);
  if (options.json) {
    console.log(JSON.stringify(described, null, 2));
    return;
  }
  logger.success(t('ruleUpdated', described.description, described.id));
  if (described.accountId !== null) {
    console.log(`  ${chalk.gray(`${t('labelAccount')}:`)} ${described.accountName ?? described.accountId}`);
  }
  console.log(`  ${chalk.gray(`${t('labelKeywords')}:`)} ${described.keywords.join(', ')}`);
  console.log(`  ${chalk.gray(`${t('statusActive')}:`)} ${described.active ? chalk.green('✓') : chalk.gray('✗')}`);
}
