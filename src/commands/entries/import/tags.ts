import { checkReference, readRegistry, type RegistryRecord } from '../../../lib/reference.js';
import type { ImportPlanItem } from './document.js';
import { resolveEach, type Resolution } from './resolve-each.js';

/**
 * Each distinct tag the selection names, by the identifier written in it (id, alias, or name), resolved
 * against the Tag registry, read once and only when an item names a tag. One problem per item whose tag
 * src/lib/reference.ts refuses for a write: unknown, inactive, or a name several active tags share.
 */
export async function selectionTags(
  items: readonly ImportPlanItem[],
): Promise<{ tags: Map<string, number>; problems: string[] }> {
  let registry: readonly RegistryRecord['tags'][] | null = null;
  const { resolved, problems } = await resolveEach(items, (item) => item.tags ?? [], async (input): Promise<Resolution<number>> => {
    registry ??= await readRegistry('tags');
    const checked = checkReference('tags', input, registry, 'write');
    return 'error' in checked ? checked : { value: checked.record.id };
  });
  return { tags: resolved, problems };
}
