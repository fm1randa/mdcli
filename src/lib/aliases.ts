import { getFullConfig, setAliases } from './config.js';
import { logger } from '../utils/logger.js';
import { t } from './i18n/index.js';
import type { Alias, AliasMap, AliasType } from '../types/index.js';
import { parseId } from '../utils/parse.js';
import { newTable } from '../utils/table.js';

function loadAliases(): AliasMap {
  const config = getFullConfig();
  return {
    accounts: config.aliases?.accounts ?? [],
    categories: config.aliases?.categories ?? [],
    tags: config.aliases?.tags ?? [],
  };
}

function saveAliases(aliases: AliasMap): void {
  setAliases(aliases);
}

export function getAliases(type: AliasType): Alias[] {
  return loadAliases()[type];
}

export function addAlias(type: AliasType, id: number, name: string): { success: boolean; error?: string } {
  const aliases = loadAliases();
  const list = aliases[type];

  const nameExists = list.some((a) => a.name === name);
  if (nameExists) {
    return { success: false, error: t('errorAliasExists', name) };
  }

  const existingForId = list.find((a) => a.id === id);
  if (existingForId) {
    return { success: false, error: t('errorAliasIdExists', id, existingForId.name) };
  }

  list.push({ id, name });
  saveAliases(aliases);
  return { success: true };
}

export function updateAlias(type: AliasType, id: number, newName: string): { success: boolean; error?: string } {
  const aliases = loadAliases();
  const list = aliases[type];

  const index = list.findIndex((a) => a.id === id);
  if (index === -1) {
    return { success: false, error: t('errorAliasNotFoundForId', id) };
  }

  const nameConflicts = list.some((a, i) => i !== index && a.name === newName);
  if (nameConflicts) {
    return { success: false, error: t('errorAliasExists', newName) };
  }

  list[index].name = newName;
  saveAliases(aliases);
  return { success: true };
}

export function removeAlias(type: AliasType, identifier: string): { success: boolean; error?: string } {
  const aliases = loadAliases();
  const list = aliases[type];

  const numId = parseId(identifier);
  let index = numId !== undefined ? list.findIndex((a) => a.id === numId) : -1;

  if (index === -1) {
    index = list.findIndex((a) => a.name === identifier);
  }

  if (index === -1) {
    return { success: false, error: t('errorAliasNotFound', identifier) };
  }

  list.splice(index, 1);
  saveAliases(aliases);
  return { success: true };
}

/** Print the Aliases of `type`: JSON with `json`, else a table headed for `entity`. */
export function printAliases(type: AliasType, entity: string, json: boolean): void {
  const aliases = getAliases(type);
  if (json) {
    console.log(JSON.stringify(aliases, null, 2));
    return;
  }
  if (aliases.length === 0) {
    logger.info(t('aliasNone'));
    return;
  }
  const table = newTable({
    head: [t('labelId'), t('aliasColumn')],
    style: { head: ['cyan'] },
  });
  for (const alias of aliases) {
    table.push([alias.id.toString(), alias.name]);
  }
  logger.header(t('aliasListHeader', entity, aliases.length));
  console.log(table.toString());
}
