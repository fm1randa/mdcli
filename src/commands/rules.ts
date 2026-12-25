import { Command } from 'commander';
import chalk from 'chalk';
import { logger } from '../utils/logger.js';
import { action } from '../utils/action.js';
import { t } from '../lib/i18n/index.js';
import { loadRules } from '../lib/rules.js';
import { newTable } from '../utils/table.js';
import { cell, listCell, truncate } from '../utils/text.js';
import { formatType } from './entries/format.js';
import { UnknownValue, type Decoded } from '../lib/unknown-value.js';
import type { NormalizedRule } from '../types/index.js';
import { collectKeyword, updateRuleAction } from './rules-update.js';

const DESCRIPTION_WIDTH = 20;
const COL_WIDTHS = [6, DESCRIPTION_WIDTH, 15, 22, 22, 32, 14, 8];

/** A registry name, or its ID when the name is unknown (e.g. a deleted account). */
function named(id: number | null | UnknownValue, name: string | null | UnknownValue): string | null {
  // equivalent-mutant logical -- a rule's name is unknown exactly when its id is (nameOf, src/lib/rules.ts)
  if (id instanceof UnknownValue || name instanceof UnknownValue) return t('statusUnknown');
  return id === null ? null : name ?? String(id);
}

/** The account, `origin → destination` for a transfer, and the plastic of a card rule. */
function accountCell(rule: Decoded<NormalizedRule>): string | null {
  const account = named(rule.accountId, rule.accountName);
  const destination = named(rule.destinationAccountId, rule.destinationAccountName);
  const plastic = named(rule.plasticId, rule.plasticName);
  const accounts = destination === null ? account : `${account ?? '?'} → ${destination}`;
  return plastic === null ? accounts : `${accounts ?? '?'} (${plastic})`;
}

async function listAction(options: { json?: boolean }): Promise<void> {
  const rules = await loadRules();

  if (options.json) {
    console.log(JSON.stringify(rules, null, 2));
    return;
  }

  const table = newTable({
    head: [
      t('labelId'), t('labelDescription'), t('labelType'), t('labelKeywords'),
      t('labelCategory'), t('labelAccount'), t('labelTags'), t('statusActive'),
    ],
    style: { head: ['cyan'] },
    colWidths: COL_WIDTHS,
    wordWrap: true,
  });

  for (const rule of rules) {
    table.push([
      cell(rule.id),
      cell(rule.description, (description) => truncate(description, DESCRIPTION_WIDTH)),
      cell(rule.type, formatType),
      listCell(rule.keywords),
      cell(named(rule.categoryId, rule.categoryName)),
      cell(accountCell(rule)),
      listCell(rule.tagNames),
      cell(rule.active, (active) => (active ? chalk.green('✓') : chalk.gray('✗'))),
    ]);
  }

  logger.header(t('rulesHeader', rules.length));
  console.log(table.toString());
}

export const rulesCommand = new Command('rules')
  .description(t('rulesDescription'));

rulesCommand
  .command('list')
  .description(t('rulesListDescription'))
  .option('--json', t('jsonOption'))
  .action(action(listAction));

rulesCommand
  .command('update <id>')
  .description(t('rulesUpdateDescription'))
  .option('-a, --account <account>', t('rulesUpdateAccountOption'))
  .option('-k, --keyword <keyword>', t('rulesUpdateKeywordOption'), collectKeyword)
  .option('--active', t('rulesUpdateActiveOption'))
  .option('--inactive', t('rulesUpdateInactiveOption'))
  .option('--json', t('jsonOption'))
  .action(action(updateRuleAction));
