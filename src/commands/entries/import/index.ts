import { Command } from 'commander';
import { action } from '../../../utils/action.js';
import { t } from '../../../lib/i18n/index.js';
import { listAction } from './list.js';
import { planHelp } from './plan-help.js';
import { runAction } from './run.js';

export const importCommand = new Command('import')
  .description(t('importCommandDescription'));

importCommand
  .command('list')
  .description(t('importListDescription'))
  .requiredOption('-a, --account <identifier>', t('importAccountOption'))
  .option('--since <date>', t('importSinceHelp'))
  .option('--search-from <date>', t('importSearchFromHelp'))
  .option('--search-to <date>', t('importSearchToHelp'))
  .option('--auto-link <mode>', t('importAutoLinkOption'))
  .option('--rules', t('importRulesOption'))
  .option('--no-rules', t('importNoRulesOption'))
  .option('--ai', t('importAiOption'))
  .option('--no-ai', t('importNoAiOption'))
  .option('--json', t('jsonOption'))
  .addHelpText('after', t('importNotes'))
  .action(action(listAction));

importCommand
  .command('run')
  .description(t('importRunDescription'))
  .requiredOption('-a, --account <identifier>', t('importAccountOption'))
  .option('--ids <prefixes>', t('importIdsOption'))
  .option('-c, --category <identifier>', t('importCategoryOption'))
  .option('--reject <prefixes>', t('importRejectOption'))
  .option('--plan <file>', t('importPlanOption'))
  .option('--edit', t('importEditOption'))
  .option('--include-duplicates', t('importIncludeDuplicatesOption'))
  .option('--overwrite', t('importOverwriteOption'))
  .option('--no-overwrite', t('importNoOverwriteOption'))
  .option('--fill-description', t('importFillDescriptionOption'))
  .option('--no-fill-description', t('importNoFillDescriptionOption'))
  .option('--auto-link <mode>', t('importAutoLinkOption'))
  .option('--rules', t('importRulesOption'))
  .option('--no-rules', t('importNoRulesOption'))
  .option('--ai', t('importAiOption'))
  .option('--no-ai', t('importNoAiOption'))
  .option('--notes-from-description', t('importNotesOption'))
  .option('--no-notes-from-description', t('importNoNotesOption'))
  .option('--since <date>', t('importSinceHelp'))
  .option('--search-from <date>', t('importSearchFromHelp'))
  .option('--search-to <date>', t('importSearchToHelp'))
  .option('--dry-run', t('importDryRunOption'))
  .option('--yes', t('importYesOption'))
  .option('--json', t('importJsonOption'))
  .addHelpText('after', () => `${t('importNotes')}\n${planHelp()}`)
  .action(action(runAction));
