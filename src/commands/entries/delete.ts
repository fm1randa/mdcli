import chalk from 'chalk';
import { logger } from '../../utils/logger.js';
import { t } from '../../lib/i18n/index.js';
import { promptConfirmation } from '../../utils/prompt.js';
import { fetchEntryToDelete, deleteEntry } from '../../lib/api.js';
import { exitAfterFlush } from '../../utils/action.js';
import { formatCurrency } from '../../utils/currency.js';
import { cell } from '../../utils/text.js';
import { entrySymbol } from './names.js';
import { printScope, resolveSeriesScope, scopeJson, todosFlag, type SeriesScope } from './series.js';
import { parseEntryId } from './entry-id.js';

interface DeleteOptions {
  dangerouslySkipConfirmation?: boolean;
  scope?: SeriesScope;
  json?: boolean;
}


export async function deleteAction(id: string, options: DeleteOptions): Promise<void> {
  const entryId = parseEntryId(id);

  const entry = await fetchEntryToDelete(entryId);
  const scope = resolveSeriesScope(entryId, entry, options.scope, {
    thisOnlyWarning: t('warningSeriesThisOnlyDelete', entryId, String(entry.parcela)),
    detachedOccurrence: t('errorDetachedSeriesDelete', entryId, String(entry.parcela)),
  });

  if (!options.dangerouslySkipConfirmation) {
    const symbol = await entrySymbol(entry.conta);
    console.log(chalk.yellow(`\n${t('entriesDeleteHeader')}`));
    console.log(`  ${chalk.gray(`${t('labelId')}:`)} ${cell(entry.id)}`);
    console.log(`  ${chalk.gray(`${t('labelDescription')}:`)} ${cell(entry.descricao)}`);
    console.log(`  ${chalk.gray(`${t('labelValue')}:`)} ${cell(entry.valor, (value) => formatCurrency(value, symbol))}`);
    console.log(`  ${chalk.gray(`${t('labelDate')}:`)} ${cell(entry.data)}`);
    if (scope !== undefined) {
      console.log(`  ${chalk.gray(`${t('labelSeries')}:`)} ${entry.parcela}`);
      printScope(scope);
    }
    console.log();

    const question = scope === 'following' ? t('confirmDeleteSeriesEntry') : t('confirmDeleteEntry');
    const confirmed = await promptConfirmation(chalk.red(question));

    if (!confirmed) {
      logger.info(t('deletionCancelled'));
      await exitAfterFlush(0);
    }
  }

  await deleteEntry(entryId, todosFlag(scope));

  if (options.json) {
    console.log(JSON.stringify({ deleted: true, id: entryId, ...scopeJson(scope) }, null, 2));
    return;
  }

  logger.success(scope === 'following' ? t('entryAndFollowingDeleted', entryId) : t('entryDeleted', entryId));
}
