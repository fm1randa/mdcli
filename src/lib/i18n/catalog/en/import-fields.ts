import type { ptBRImportFields } from '../pt-BR/import-fields.js';

/** Messages for the fields `--plan` and `--edit` write on a row besides its action: notes. */
export const enImportFields: typeof ptBRImportFields = {
  importEditNotesCommand: () =>
    '#   notes: <text>   (below import or conciliate) replaces the row\'s notes; empty clears them',
  importEditNotesWithoutCommand: (where: string) =>
    `${where}: "notes:" goes below an import or conciliate line.`,
  importEditNotesTwice: (id: string) => `${id}: has more than one "notes:" line.`,
  errorPlanNotes: () => '"notes" must be text.',
  errorNotesOnlyImportOrConciliate: () => 'only import and conciliate take notes.',
  errorConciliateNotesNeedSetting: () =>
    'the web app sends a linked entry\'s notes only with "Salvar descrição original como Observações" on: ' +
    'turn the preference on or pass --notes-from-description.',
};
