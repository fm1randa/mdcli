import { Command } from 'commander';
import { logger } from '../utils/logger.js';
import { action } from '../utils/action.js';
import { t } from '../lib/i18n/index.js';
import { loadUsageSettings } from '../lib/usage-settings.js';
import { newTable } from '../utils/table.js';

/** A setting's value as the table shows it: text as is, anything else (booleans, numbers, objects) as JSON. */
function formatSetting(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

async function settingsAction(options: { json?: boolean }): Promise<void> {
  const settings = await loadUsageSettings();

  if (options.json) {
    console.log(JSON.stringify(settings, null, 2));
    return;
  }

  const entries = Object.entries(settings);
  const table = newTable({ head: [t('labelSetting'), t('labelValue')], style: { head: ['cyan'] } });
  for (const [key, value] of entries) table.push([key, formatSetting(value)]);

  logger.header(t('settingsHeader', entries.length));
  console.log(table.toString());
}

export const settingsCommand = new Command('settings')
  .description(t('settingsDescription'))
  .option('--json', t('jsonOption'))
  .action(action(settingsAction));
