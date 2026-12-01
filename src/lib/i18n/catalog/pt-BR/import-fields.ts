/** Messages for the fields `--plan` and `--edit` write on a row besides its action: notes and tags. */
export const ptBRImportFields = {
  importEditNotesCommand: () =>
    '#   notes: <texto>   (abaixo de import ou conciliate) troca as observações da linha; vazio as apaga',
  importEditTagsCommand: () =>
    '#   tags: <tag>, <tag>   (abaixo de import) troca as tags sugeridas (ID, alias ou nome); vazio as apaga',
  importEditFieldWithoutCommand: (where: string, mark: string) =>
    `${where}: "${mark}" vai abaixo de uma linha de comando.`,
  importEditFieldTwice: (id: string, mark: string) => `${id}: tem mais de uma linha "${mark}".`,
  errorPlanTags: () => '"tags" deve ser uma lista de IDs, aliases ou nomes de tag.',
  errorTagsOnlyImport: () =>
    'só import aceita tags: na conciliação o app web envia as tags da própria transação bancária.',
  errorImportUnknownTag: (input: string) => `tag desconhecida: "${input}".`,
  errorImportInactiveTag: (input: string) => `a tag "${input}" está inativa.`,
  importEditRepeatedEntry: (id: string) => `${id}: o mesmo lançamento aparece duas vezes.`,
  errorPlanEntries: () => '"entries" deve ser uma lista de 2 ou mais IDs de lançamento diferentes.',
  errorPlanEntriesOnlyConciliate: () => '"entries" só vale para conciliate.',
  errorPlanEntryAndEntries: () => 'use "entry" (um lançamento) ou "entries" (vários), não os dois.',
  errorGroupEntryNotFound: (ids: string) =>
    `lançamento(s) ${ids} fora da janela de busca da conciliação (amplie com --search-from/--search-to).`,
  errorGroupSum: (sum: string, bank: string) =>
    `os lançamentos somam ${sum}, e o valor do banco é ${bank}: o app web só agrupa quando a soma é o valor do banco.`,
  errorEntryLinkedTwice: (id: number, prefix: string) => `o lançamento ${id} já está vinculado a ${prefix}.`,
  errorImportAmbiguousTag: (input: string, ids: string) =>
    `o nome "${input}" é de mais de uma tag ativa (${ids}): use o ID.`,
  errorPlanNotes: () => '"notes" deve ser um texto.',
  errorNotesOnlyImportOrConciliate: () => 'só import e conciliate aceitam observações (notes).',
  errorConciliateNotesNeedSetting: () =>
    'o app web só envia as observações de um lançamento vinculado com "Salvar descrição original como Observações" ' +
    'ligado: ligue a preferência ou passe --notes-from-description.',
};
