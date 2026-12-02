import { getAliases } from './aliases.js';
import { t } from './i18n/index.js';
import { sameName } from './name-cache.js';
import type { TagsResponse } from '../types/index.js';
import { parseId } from '../utils/parse.js';

type Tag = TagsResponse[number];

/** The outcome of resolving a tag reference against the Tag registry. */
export type TagReference =
  | { kind: 'resolved'; id: number }
  | { kind: 'unknown' }
  | { kind: 'inactive' }
  | { kind: 'ambiguous'; ids: number[] };

/**
 * The tag `input` names (an ID, an Alias, or a name), following the web app, which offers only active
 * tags: an inactive tag is refused however it is named, and a name several active tags share is
 * ambiguous. An explicit reference (a number or an Alias) points at one exact tag.
 */
export function resolveTagReference(input: string, registry: readonly Tag[]): TagReference {
  const id = parseId(input) ?? getAliases('tags').find((alias) => alias.name === input)?.id;
  const matches = id === undefined ? registry.filter((tag) => sameName(tag.nome, input)) : registry.filter((tag) => tag.id === id);
  if (matches.length === 0) return { kind: 'unknown' };
  const active = matches.filter((tag) => tag.status);
  if (active.length === 0) return { kind: 'inactive' };
  if (active.length > 1) return { kind: 'ambiguous', ids: active.map((tag) => tag.id) };
  return { kind: 'resolved', id: active[0].id };
}

/** Why a tag reference that did not resolve is refused. */
export function tagReferenceError(input: string, reference: Exclude<TagReference, { kind: 'resolved' }>): string {
  if (reference.kind === 'inactive') return t('errorImportInactiveTag', input);
  if (reference.kind === 'ambiguous') return t('errorImportAmbiguousTag', input, reference.ids.join(', '));
  return t('errorImportUnknownTag', input);
}
