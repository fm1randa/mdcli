import { Command } from 'commander';
import { addAlias, printAliases, removeAlias, updateAlias } from '../lib/aliases.js';
import { action, exitWithError } from '../utils/action.js';
import { logger } from '../utils/logger.js';
import { parseId } from '../utils/parse.js';
import { t } from '../lib/i18n/index.js';
import type { AliasType } from '../types/index.js';

/** The entity name each alias command is built for. */
const ALIAS_ENTITIES: Record<AliasType, () => string> = {
  accounts: () => t('aliasEntityAccount'),
  categories: () => t('aliasEntityCategory'),
  tags: () => t('aliasEntityTag'),
};

/** Attach identical `alias` add/list/rm/update subcommands for the given entity type. */
export function buildAliasCommand(parent: Command, type: AliasType): Command {
  const entity = ALIAS_ENTITIES[type]();

  const aliasCommand = parent.command('alias').description(t('aliasManageDescription', entity));

  aliasCommand
    .command('add')
    .description(t('aliasAddDescription', entity))
    .requiredOption('--id <id>', t('aliasIdOption', entity))
    .requiredOption('--name <name>', t('aliasNameOption'))
    .action(
      action((options: { id: string; name: string }) => {
        const id = parseId(options.id);
        if (id === undefined) {
          exitWithError(t('errorInvalidAliasId'));
        }
        const result = addAlias(type, id, options.name);
        if (result.success) {
          logger.success(t('aliasAdded', options.name, entity, id));
        } else {
          exitWithError(result.error ?? t('errorAliasAddFailed'));
        }
      }),
    );

  aliasCommand
    .command('list')
    .description(t('aliasListDescription', entity))
    .option('--json', t('jsonOption'))
    .action(
      action((options: { json?: boolean }) => {
        printAliases(type, entity, options.json === true);
      }),
    );

  aliasCommand
    .command('rm')
    .description(t('aliasRemoveDescription', entity))
    .option('--id <id>', t('aliasIdOption', entity))
    .option('--name <name>', t('aliasNameOption'))
    .action(
      action((options: { id?: string; name?: string }) => {
        const identifier = options.id ?? options.name;
        if (!identifier) {
          exitWithError(t('errorAliasIdOrName'));
        }
        const result = removeAlias(type, identifier);
        if (result.success) {
          logger.success(t('aliasRemoved'));
        } else {
          exitWithError(result.error ?? t('errorAliasRemoveFailed'));
        }
      }),
    );

  aliasCommand
    .command('update')
    .description(t('aliasUpdateDescription', entity))
    .requiredOption('--id <id>', t('aliasIdOption', entity))
    .requiredOption('--name <name>', t('aliasNewNameOption'))
    .action(
      action((options: { id: string; name: string }) => {
        const id = parseId(options.id);
        if (id === undefined) {
          exitWithError(t('errorInvalidAliasId'));
        }
        const result = updateAlias(type, id, options.name);
        if (result.success) {
          logger.success(t('aliasUpdated', options.name, entity, id));
        } else {
          exitWithError(result.error ?? t('errorAliasUpdateFailed'));
        }
      }),
    );

  return aliasCommand;
}
