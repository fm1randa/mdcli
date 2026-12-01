import type { ptBRImportFields } from '../pt-BR/import-fields.js';

/** Messages for the fields `--plan` and `--edit` write on a row besides its action: notes and tags. */
export const enImportFields: typeof ptBRImportFields = {
  importEditNotesCommand: () =>
    '#   notes: <text>   (below import or conciliate) replaces the row\'s notes; empty clears them',
  importEditTagsCommand: () =>
    '#   tags: <tag>, <tag>   (below import) replaces the suggested tags (ID, alias, or name); empty clears them',
  importEditFieldWithoutCommand: (where: string, mark: string) =>
    `${where}: "${mark}" goes below a command line.`,
  importEditFieldTwice: (id: string, mark: string) => `${id}: has more than one "${mark}" line.`,
  errorPlanTags: () => '"tags" must be a list of tag IDs, aliases, or names.',
  errorTagsOnlyImport: () =>
    'only import takes tags: on a link the web app sends the bank transaction\'s own tags.',
  errorImportUnknownTag: (input: string) => `unknown tag: "${input}".`,
  errorImportInactiveTag: (input: string) => `the tag "${input}" is inactive.`,
  importEditRepeatedEntry: (id: string) => `${id}: the same entry appears twice.`,
  errorPlanEntries: () => '"entries" must be a list of 2 or more distinct entry IDs.',
  errorPlanEntriesOnlyConciliate: () => '"entries" only applies to conciliate.',
  errorPlanEntryAndEntries: () => 'use "entry" (one entry) or "entries" (several), not both.',
  errorGroupEntryNotFound: (ids: string) =>
    `entry ${ids} is outside the conciliation search window (widen it with --search-from/--search-to).`,
  errorGroupSum: (sum: string, bank: string) =>
    `the entries add up to ${sum} and the bank value is ${bank}: the web app groups only when they add up to the bank value.`,
  errorEntryLinkedTwice: (id: number, prefix: string) => `entry ${id} is already linked to ${prefix}.`,
  errorImportAmbiguousTag: (input: string, ids: string) =>
    `the name "${input}" belongs to more than one active tag (${ids}): use the ID.`,
  errorPlanNotes: () => '"notes" must be text.',
  errorNotesOnlyImportOrConciliate: () => 'only import and conciliate take notes.',
  errorConciliateNotesNeedSetting: () =>
    'the web app sends a linked entry\'s notes only with "Salvar descrição original como Observações" on: ' +
    'turn the preference on or pass --notes-from-description.',
};
