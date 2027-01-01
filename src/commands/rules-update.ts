import chalk from 'chalk';
import { logger } from '../utils/logger.js';
import { exitWithError } from '../utils/action.js';
import { fetchPlastics, fetchRuleToUpdate, updateRule } from '../lib/api.js';
import { describeRule, hasHiddenKeyword, keywordsNome, moveRule } from '../lib/rules.js';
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

/** Collects a repeated --keyword. */
export function collectKeyword(value: string, previous: string[] = []): string[] {
  return [...previous, value];
}

/** `rule` on the account --account names, with the plastics loaded only when the rule has one. */
async function ruleOnAccount(rule: Rule, input: string): Promise<Rule> {
  const account = await resolveReferenceOrThrow('accounts', input, 'write');
  return moveRule(rule, account.id, rule.plastico == null ? [] : await fetchPlastics());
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

  const existing = await fetchRuleToUpdate(ruleId);
  if (!existing) exitWithError(t('errorRuleNotFound', ruleId));

  const moved = options.account === undefined ? existing : await ruleOnAccount(existing, options.account);
  const rule: Rule = { ...moved, nome: nome ?? existing.nome, status: statusOf(existing, options) };
  // Named before the write, so a read that fails stops the run with nothing saved.
  const described = await describeRule(rule);
  await updateRule(ruleId, rule);

  // On stderr, so the --json document stays the rule alone.
  if (nome !== undefined && hasHiddenKeyword(rule)) {
    console.error(chalk.yellow('⚠'), t('warningRuleKeywordHidden', rule.descricao));
  }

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
