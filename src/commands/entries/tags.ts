import { exitWithError } from '../../utils/action.js';
import { t } from '../../lib/i18n/index.js';
import { resolveIds } from '../../lib/aliases.js';
import { fetchTags } from '../../lib/api.js';
import { resolveTagReference, tagReferenceError } from '../../lib/tag-resolution.js';

/** Tag IDs to filter by, for a comma-separated list of Identifiers; exits naming the ones that match no Tag. */
export async function resolveTags(input: string): Promise<number[]> {
  const { ids, unresolved } = await resolveIds('tags', input);
  if (unresolved.length > 0) {
    exitWithError(t('errorUnknownTags', unresolved.join(', ')));
  }
  return ids;
}

/**
 * Tag IDs to write on an entry (create, update), for a comma-separated list of Identifiers, resolved
 * the way the import resolves them (`resolveTagReference`). Exits naming the unknown ones, or on the
 * first inactive or ambiguous one.
 */
export async function resolveTagsToWrite(input: string): Promise<number[]> {
  const registry = await fetchTags();
  const ids: number[] = [];
  const unknown: string[] = [];
  for (const part of input.split(',').map((s) => s.trim())) {
    const reference = resolveTagReference(part, registry);
    if (reference.kind === 'resolved') ids.push(reference.id);
    else if (reference.kind === 'unknown') unknown.push(part);
    else exitWithError(tagReferenceError(part, reference));
  }
  if (unknown.length > 0) {
    exitWithError(t('errorUnknownTags', unknown.join(', ')));
  }
  return ids;
}
