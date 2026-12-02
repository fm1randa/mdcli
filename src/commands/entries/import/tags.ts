import { fetchTags } from '../../../lib/api.js';
import { resolveTagReference, tagReferenceError } from '../../../lib/tag-resolution.js';
import type { ImportPlanItem } from './document.js';

/**
 * Each distinct tag the selection names, by the identifier written in it (id, alias, or name), resolved
 * against the Tag registry, read once and only when an item names a tag. One problem per item whose tag
 * `resolveTagReference` refuses: unknown, inactive, or a name several active tags share.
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
        const reference = resolveTagReference(input, registry);
        if (reference.kind === 'resolved') tags.set(input, reference.id);
        else refused.set(input, tagReferenceError(input, reference));
      }
      const error = refused.get(input);
      if (error !== undefined) problems.push(`${item.id}: ${error}`);
    }
  }
  return { tags, problems };
}
