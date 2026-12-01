/** Messages for the fields `--plan` and `--edit` write on a row besides its action: notes. */
export const ptBRImportFields = {
  importEditNotesCommand: () =>
    '#   notes: <texto>   (abaixo de import ou conciliate) troca as observações da linha; vazio as apaga',
  importEditNotesWithoutCommand: (where: string) =>
    `${where}: "notes:" vai abaixo de uma linha import ou conciliate.`,
  importEditNotesTwice: (id: string) => `${id}: tem mais de uma linha "notes:".`,
  errorPlanNotes: () => '"notes" deve ser um texto.',
  errorNotesOnlyImportOrConciliate: () => 'só import e conciliate aceitam observações (notes).',
  errorConciliateNotesNeedSetting: () =>
    'o app web só envia as observações de um lançamento vinculado com "Salvar descrição original como Observações" ' +
    'ligado: ligue a preferência ou passe --notes-from-description.',
};
