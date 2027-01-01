import type { MoneyText } from '../../../../types/index.js';

/** The `--plan` format in the help, and messages for the fields `--plan` and `--edit` write besides the action. */
export const ptBRImportFields = {
  importPlanRequiredKey: (key: string) => `${key} (obrigatória)`,
  importPlanNotes: (example: string, keys: string) =>
    `\nO arquivo de --plan é um JSON com uma lista "transactions":\n  ${example}\n` +
    'Cada item leva "id" (o prefixo que entries import list mostra) e "action". As outras chaves, por ação:\n' +
    `${keys}\n` +
    '"entry" vincula um lançamento e "entries" dois ou mais, nunca as duas; sem elas, conciliate usa o lançamento\n' +
    'vinculado automaticamente. "notes" num conciliate exige a preferência de observações ou --notes-from-description.\n' +
    'A saída de entries import list --json já é um plano: edite as ações e passe o arquivo para --plan (uma linha\n' +
    'import sem categoria recusa o plano inteiro). Ela leva o "since" e o "search" da listagem; num plano escrito à\n' +
    'mão, inclua "since" ao lado de "transactions" ou passe --since para carregar o mesmo extrato.',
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
  importEditRepeatedEntry: (id: string) => `${id}: o mesmo lançamento aparece duas vezes.`,
  errorPlanEntries: () => '"entries" deve ser uma lista de 2 ou mais IDs de lançamento diferentes.',
  errorPlanEntriesOnlyConciliate: () => '"entries" só vale para conciliate.',
  errorPlanEntryAndEntries: () => 'use "entry" (um lançamento) ou "entries" (vários), não os dois.',
  errorGroupEntryNotFound: (ids: string) =>
    `lançamento(s) ${ids} fora da janela de busca da conciliação (amplie com --search-from/--search-to).`,
  errorGroupSum: (sum: string, bank: string) =>
    `os lançamentos somam ${sum}, e o valor do banco é ${bank}: o app web só agrupa quando a soma é o valor do banco.`,
  errorEntryLinkedTwice: (id: number, prefix: string) => `o lançamento ${id} já está vinculado a ${prefix}.`,
  errorGroupAlreadyRecords: (groupId: string) =>
    `o agrupado ${groupId} já a registra (conciliado, mesma data e valor). Pule-a (skip) ou, se a correspondência está errada, importe só ela com --ids e --auto-link never.`,
  importEditConciliatedGroup: (prefix: string, groupId: string) => `# ${prefix}: já conciliado no agrupado ${groupId}`,
  importUnreconciledGroup: (prefix: string, groupIds: string) =>
    `${prefix}: agrupado não conciliado com a mesma data e valor (${groupIds}). Importar a transação pode duplicar o que ele já registra; confira no app web antes.`,
  importValueChanges: (prefix: string, entryIds: string, before: MoneyText, after: MoneyText) =>
    `${prefix}: o valor do lançamento ${entryIds} muda de ${before} para ${after}, o do banco.`,
  errorPlanNotes: () => '"notes" deve ser um texto.',
  errorNotesOnlyImportOrConciliate: () => 'só import e conciliate aceitam observações (notes).',
  errorConciliateNotesNeedSetting: () =>
    'o app web só envia as observações de um lançamento vinculado com "Salvar descrição original como Observações" ' +
    'ligado: ligue a preferência ou passe --notes-from-description.',
};
