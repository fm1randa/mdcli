import { fetchTags } from '../../../lib/api.js';
import { getAliases } from '../../../lib/aliases.js';
import { t } from '../../../lib/i18n/index.js';
import { sameName } from '../../../lib/name-cache.js';
import type { TagsResponse } from '../../../types/index.js';
import { parseId } from '../../../utils/parse.js';
import type { ImportPlanItem } from './document.js';

type Tag = TagsResponse[number];

/**
 * Each distinct tag the selection names, by the identifier written in it (id, alias, or name), resolved
 * against the Tag registry, read once and only when an item names a tag. One problem per item whose tag is
 * unknown, inactive (the web lists only active tags), or a name several active tags share.
 */
export async function selectionTags(
  items: readonly ImportPlanItem[],
): Promise<{ tags: Map<string, number>; problems: string[] }> {
  const tags = new Map<string, number>();
  const problems: string[] = [];
  const named = items.filter((item) => item.tags !== null && item.tags.length > 0);
  if (named.length === 0) return { tags, problems };
  const registry = await fetchTags();
  const refused = new Map<string, string>();
  for (const item of named) {
    for (const input of item.tags ?? []) {
      if (!tags.has(input) && !refused.has(input)) {
        const checked = checkTag(input, registry);
        if (typeof checked === 'string') refused.set(input, checked);
        else tags.set(input, checked);
      }
      const error = refused.get(input);
      if (error !== undefined) problems.push(`${item.id}: ${error}`);
    }
  }
  return { tags, problems };
}

function checkTag(input: string, registry: readonly Tag[]): number | string {
  const id = parseId(input) ?? getAliases('tags').find((alias) => alias.name === input)?.id;
  if (id !== undefined) {
    const tag = registry.find((item) => item.id === id);
    if (tag === undefined) return t('errorImportUnknownTag', input);
    return tag.status ? tag.id : t('errorImportInactiveTag', input);
  }
  const same = registry.filter((tag) => sameName(tag.nome, input));
  const active = same.filter((tag) => tag.status);
  if (active.length === 1) return active[0].id;
  if (active.length > 1) return t('errorImportAmbiguousTag', input, active.map((tag) => tag.id).join(', '));
  return same.length > 0 ? t('errorImportInactiveTag', input) : t('errorImportUnknownTag', input);
}
