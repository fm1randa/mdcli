import type { MoneyText } from '../../../../types/index.js';
import type { ptBRImportFields } from '../pt-BR/import-fields.js';

/** The `--plan` format in the help, and messages for the fields `--plan` and `--edit` write besides the action. */
export const enImportFields: typeof ptBRImportFields = {
  importPlanRequiredKey: (key: string) => `${key} (required)`,
  importPlanNotes: (example: string, keys: string) =>
    `\nThe --plan file is JSON with a "transactions" list:\n  ${example}\n` +
    'Each item has "id" (the prefix entries import list shows) and "action". The other keys, by action:\n' +
    `${keys}\n` +
    '"entry" links one entry and "entries" two or more, never both; without them, conciliate uses the automatically\n' +
    'linked entry. "notes" on a conciliate needs the notes preference or --notes-from-description.\n' +
    'The output of entries import list --json is already a plan: edit the actions and pass the file to --plan (an\n' +
    'import row without a category makes the whole plan be refused). It carries the listing\'s "since" and "search"; in\n' +
    'a hand-written plan, put "since" beside "transactions" or pass --since to load the same statement.',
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
  importEditRepeatedEntry: (id: string) => `${id}: the same entry appears twice.`,
  errorPlanEntries: () => '"entries" must be a list of 2 or more distinct entry IDs.',
  errorPlanEntriesOnlyConciliate: () => '"entries" only applies to conciliate.',
  errorPlanEntryAndEntries: () => 'use "entry" (one entry) or "entries" (several), not both.',
  errorGroupEntryNotFound: (ids: string) =>
    `entry ${ids} is outside the conciliation search window (widen it with --search-from/--search-to).`,
  errorGroupSum: (sum: string, bank: string) =>
    `the entries add up to ${sum} and the bank value is ${bank}: the web app groups only when they add up to the bank value.`,
  errorEntryLinkedTwice: (id: number, prefix: string) => `entry ${id} is already linked to ${prefix}.`,
  errorGroupAlreadyRecords: (groupId: string) =>
    `group ${groupId} already records it (reconciled, same date and value). Skip it or, if the match is wrong, import only it with --ids and --auto-link never.`,
  importEditConciliatedGroup: (prefix: string, groupId: string) => `# ${prefix}: already reconciled in group ${groupId}`,
  importUnreconciledGroup: (prefix: string, groupIds: string) =>
    `${prefix}: unreconciled group with the same date and value (${groupIds}). Importing the transaction may duplicate what it already records; check the web app first.`,
  importValueChanges: (prefix: string, entryIds: string, before: MoneyText, after: MoneyText) =>
    `${prefix}: the value of entry ${entryIds} changes from ${before} to ${after}, the bank value.`,
  errorPlanNotes: () => '"notes" must be text.',
  errorNotesOnlyImportOrConciliate: () => 'only import and conciliate take notes.',
  errorConciliateNotesNeedSetting: () =>
    'the web app sends a linked entry\'s notes only with "Salvar descrição original como Observações" on: ' +
    'turn the preference on or pass --notes-from-description.',
};
