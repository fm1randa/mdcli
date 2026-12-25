import chalk from 'chalk';
import { Option } from 'commander';
import { exitWithError } from '../../utils/action.js';
import { t } from '../../lib/i18n/index.js';
import type { SeriesLink } from '../../lib/api/entry-contract.js';

export type SeriesScope = 'this' | 'following';

/** The API's `todos` flag: true is the web's "Neste e em todos na sequência", false its "Apenas neste". */
export function todosFlag(scope: SeriesScope | undefined): boolean | undefined {
  return scope === undefined ? undefined : scope === 'following';
}

/** The scope line of an entry's printed details. */
export function printScope(scope: SeriesScope): void {
  const label = scope === 'following' ? t('scopeThisAndFollowing') : t('scopeThisOnly');
  console.log(`  ${chalk.gray(`${t('labelScope')}:`)} ${label}`);
}

/** The scope key of the `--json` output; an entry outside a series has none. */
export function scopeJson(scope: SeriesScope | undefined): { scope?: SeriesScope } {
  return scope === undefined ? {} : { scope };
}

/** --scope for commands that act on one occurrence of a recurring series. */
export function scopeOption(verb: string): Option {
  return new Option('--scope <scope>', t('scopeOptionDescription', verb)).choices(['this', 'following']);
}

/** The web app asks "Apenas neste / Neste e em todos na sequência" only for these. */
function isSeriesOccurrence(entry: SeriesLink): boolean {
  return Boolean(entry.agendaId) && Boolean(entry.parcela);
}

interface ScopeMessages {
  /** Printed to stderr when a series occurrence is touched without --scope. */
  thisOnlyWarning: string;
  /**
   * Why --scope following is refused on an occurrence the server no longer
   * links to its series: the API returns it with `parcela` but no `agendaId`
   * (the first occurrence, or one already confirmed or reconciled), and
   * `DELETE ?todos=true` on it deletes only it.
   */
  detachedOccurrence: string;
}

/**
 * The scope a change to the entry applies to. Returns undefined for an entry
 * outside a series, where a scope means nothing. Without --scope, a series
 * occurrence gets "this only" plus a warning on stderr, so --json output stays
 * parseable.
 */
export function resolveSeriesScope(
  entryId: number,
  entry: SeriesLink,
  scope: SeriesScope | undefined,
  messages: ScopeMessages
): SeriesScope | undefined {
  if (!isSeriesOccurrence(entry)) {
    if (scope === 'following') {
      if (entry.parcela) exitWithError(messages.detachedOccurrence);
      exitWithError(t('errorNotPartOfSeries', entryId));
    }
    return undefined;
  }
  if (scope === undefined) {
    console.error(chalk.yellow('⚠'), messages.thisOnlyWarning);
    return 'this';
  }
  return scope;
}
