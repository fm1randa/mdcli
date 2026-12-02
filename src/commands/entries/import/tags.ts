import { fetchTags } from '../../../lib/api.js';
import { resolveTagReference, tagReferenceError } from '../../../lib/tag-resolution.js';
import type { ImportPlanItem } from './document.js';
import { resolveEach, type Resolution } from './resolve-each.js';

/**
 * Each distinct tag the selection names, by the identifier written in it (id, alias, or name), resolved
 * against the Tag registry, read once and only when an item names a tag. One problem per item whose tag
 * `resolveTagReference` refuses: unknown, inactive, or a name several active tags share.
 */
export async function selectionTags(
  items: readonly ImportPlanItem[],
): Promise<{ tags: Map<string, number>; problems: string[] }> {
  let registry: Awaited<ReturnType<typeof fetchTags>> | null = null;
  const { resolved, problems } = await resolveEach(items, (item) => item.tags ?? [], async (input): Promise<Resolution<number>> => {
    registry ??= await fetchTags();
    const reference = resolveTagReference(input, registry);
    return reference.kind === 'resolved' ? { value: reference.id } : { error: tagReferenceError(input, reference) };
  });
  return { tags: resolved, problems };
}
