/** Categories, tags, cards, sync and aliases, in Brazilian Portuguese. */
import type { MoneyText } from '../../../../types/index.js';
import type { UnknownValue } from '../../../unknown-value.js';

export const ptBRResources = {
  // --- Categories ----------------------------------------------------------------
  categoriesManageDescription: () => 'Gerenciar as categorias',
  categoriesListDescription: () => 'Listar todas as categorias',
  categoriesListTypeOption: () => 'Mostrar apenas um tipo: expense, income ou transfer',
  categoriesActiveOnlyOption: () => 'Mostrar apenas as ativas',
  categoriesHeader: (count: number) => `Categorias (${count})`,
  categoriesCreateDescription: () => 'Criar uma categoria ou, com --parent, uma subcategoria',
  categoriesCreateNameOption: () => 'Nome da categoria',
  categoriesCreateTypeOption: () => 'expense ou income (herdado de --parent quando omitido)',
  categoriesCreateParentOption: () => 'Categoria pai (ID, alias ou nome)',
  categoriesUpdateDescription: () => 'Atualizar uma categoria (só os campos informados são alterados)',
  categoriesUpdateNameOption: () => 'Novo nome da categoria',
  categoriesUpdateParentOption: () => 'Nova categoria pai (ID, alias ou nome), como "Subcategoria de" no web; pede confirmação',
  categoriesUpdateNoParentOption: () => 'Tirar da categoria pai: vira categoria de nível superior; pede confirmação',
  categoriesUpdateYesOption: () => 'Pular a confirmação da mudança de categoria pai',
  categoriesUpdateActiveOption: () => 'Marcar a categoria como ativa',
  categoriesUpdateInactiveOption: () => 'Marcar a categoria como inativa (arquivar)',
  categoriesDeleteDescription: () => 'Excluir uma categoria, movendo os lançamentos para outra',
  categoriesDeleteMoveToOption: () => 'Categoria (ID, alias ou nome) que recebe os lançamentos',
  categoryCreated: (name: string) => `Categoria "${name}" criada com sucesso!`,
  categoryUpdated: (name: string) => `Categoria "${name}" atualizada com sucesso!`,
  categoryDeleted: (id: string | number, destination: string) =>
    `Categoria ${id} excluída; seus lançamentos agora pertencem a "${destination}".`,
  errorInvalidCategoryId: () => 'ID da categoria inválido. Deve ser um número.',
  errorCategoryIdNotFound: (id: number) => `Categoria ${id} não encontrada.`,
  errorInvalidCategoryType: (value: string) => `Tipo inválido "${value}". Use expense, income ou transfer.`,
  errorInvalidCategoryTypeParent: (value: string) => `Tipo inválido "${value}". Use expense ou income.`,
  errorCategoryTypeRequired: () =>
    'Use --type (expense ou income) para uma categoria de nível superior, ou --parent para uma subcategoria.',
  errorTransferCategorySubcategory: () => 'Categorias de transferência não podem ter subcategorias.',
  errorCategoryTypeMismatch: () => '--type não corresponde ao tipo da categoria pai.',
  errorCategoryTypeUndetermined: () => 'Não foi possível determinar o tipo da categoria.',
  errorCategoryNoChanges: () => 'Nenhuma alteração informada. Use --name, --parent, --no-parent, --active ou --inactive.',
  errorCategoryMoveRequiresYes: () => 'Mudar a categoria pai com --json requer --yes.',
  errorCategoryParentSelf: () => 'Uma categoria não pode ser subcategoria dela mesma.',
  errorCategoryParentHasChildren: (name: string) =>
    `A categoria "${name}" tem subcategorias e não pode virar subcategoria, como no web. Mova as subcategorias primeiro.`,
  errorCategoryParentIsChild: (name: string) =>
    `A categoria "${name}" já é uma subcategoria e não pode ser categoria pai, como no web.`,
  errorCategoryParentType: (name: string) => `A categoria pai deve ser do mesmo tipo de "${name}".`,
  confirmCategoryMove: (name: string, id: number, parent: string, parentId: number) =>
    `Mover a categoria "${name}" (${id}) para dentro de "${parent}" (${parentId})? Os lançamentos e as metas continuam nela, mas os relatórios e o orçamento passam a agrupá-la em "${parent}". Se "${parent}" tem meta, ela deve cobrir a soma das metas das subcategorias. (y/N) `,
  confirmCategoryDetach: (name: string, id: number) =>
    `Tirar a categoria "${name}" (${id}) da categoria pai? Os lançamentos e as metas continuam nela, mas os relatórios e o orçamento deixam de agrupá-la na categoria pai. (y/N) `,
  categoryUpdateCancelled: () => 'Alteração cancelada. Nada foi gravado.',
  errorCategorySystemEdit: (name: string) => `A categoria "${name}" não pode ser editada (categoria do sistema).`,
  errorCategorySystemDelete: (name: string) => `A categoria "${name}" não pode ser excluída (categoria do sistema).`,
  errorCategoryHasChildren: (name: string) =>
    `A categoria "${name}" tem subcategorias. Exclua ou mova-as primeiro.`,
  errorMoveToSameCategory: () => '--move-to deve ser uma categoria diferente.',
  errorMoveToSameType: (name: string) => `--move-to deve ser do mesmo tipo de "${name}".`,
  confirmDeleteCategory: (name: string, id: string | number, destination: string) =>
    `Excluir a categoria "${name}" (${id}) e mover seus lançamentos para "${destination}"? (y/N) `,

  // --- Rules ---------------------------------------------------------------------
  rulesDescription: () => 'Regras de preenchimento',
  rulesUpdateDescription: () =>
    'Alterar uma regra de preenchimento: o CLI lê a regra, muda só os campos informados e reenvia a regra inteira, como o web',
  rulesUpdateAccountOption: () => 'ID, apelido ou nome exato da conta (sem diferenciar maiúsculas); tira o plástico se ele não for desse cartão',
  rulesUpdateKeywordOption: () => 'Uma palavra-chave; repita para informar várias. Substitui todas as palavras-chave da regra; sem vírgulas',
  rulesUpdateActiveOption: () => 'Ativar a regra',
  rulesUpdateInactiveOption: () => 'Desativar a regra',
  ruleUpdated: (description: string, id: number) => `Regra de preenchimento "${description}" (${id}) atualizada.`,
  warningRuleKeywordHidden: (keyword: string) =>
    `A palavra-chave "${keyword}" é igual à descrição da regra: foi gravada, como no web, mas não aparece na lista de palavras-chave (rules list e --json).`,
  errorInvalidRuleId: () => 'ID de regra inválido. Deve ser um número.',
  errorRuleNotFound: (id: number) => `Regra de preenchimento ${id} não encontrada. Veja: mdcli rules list`,
  errorRuleNoChanges: () => 'Nenhuma alteração informada. Use --account, --keyword, --active ou --inactive.',
  errorRuleKeywordComma: (keyword: string) =>
    `A palavra-chave "${keyword}" tem vírgula: o web guarda as palavras-chave separadas por vírgula. Informe cada uma com seu próprio --keyword.`,
  errorRuleKeywordEmpty: () => 'A palavra-chave não pode ser vazia.',
  errorRuleKeywordsTooLong: (limit: number) => `As palavras-chave juntas devem ter menos de ${limit} caracteres, como no web.`,
  rulesListDescription: () => 'Listar as regras de preenchimento, na ordem do web: despesa, receita, transferência e inativas',
  rulesHeader: (count: number) => `Regras de preenchimento (${count})`,
  labelKeywords: () => 'Palavras-chave',

  // --- Usage settings ------------------------------------------------------------
  settingsDescription: () => 'Configurações de utilização da conta (só leitura), como o web as guarda',
  settingsHeader: (count: number) => `Configurações de utilização (${count})`,
  labelSetting: () => 'Configuração',
  errorUsageSettingsShape: () => 'A sessão não trouxe as configurações de utilização (usuario.conta.config) como um objeto.',

  // --- Deletion password ("Senha para exclusão de cadastros") ---------------------
  deletePasswordPrompt: () => 'Senha do Meu Dinheiro (exigida para excluir cadastros): ',
  errorDeletePasswordMissing: () => 'A configuração "Senha para exclusão de cadastros" está ligada: informe a senha para excluir.',
  errorDeletePasswordInvalid: () => 'Senha inválida. Nada foi excluído.',

  // --- Tags ----------------------------------------------------------------------
  tagsManageDescription: () => 'Gerenciar as tags',
  tagsListDescription: () => 'Listar todas as tags',
  tagsActiveOnlyOption: () => 'Mostrar apenas as ativas',
  tagsHeader: (count: number) => `Tags (${count})`,
  tagsCreateDescription: () => 'Criar uma nova tag',
  tagsCreateNameOption: () => 'Nome da tag',
  tagsCreateColorOption: () => 'Cor da tag em hexadecimal (ex.: #FF0000); padrão: cinza',
  tagsUpdateDescription: () => 'Atualizar uma tag (só os campos informados são alterados)',
  tagsUpdateNameOption: () => 'Novo nome da tag',
  tagsUpdateColorOption: () => 'Nova cor da tag em hexadecimal (ex.: #FF0000)',
  tagsUpdateActiveOption: () => 'Marcar a tag como ativa',
  tagsUpdateInactiveOption: () => 'Marcar a tag como inativa (arquivar)',
  tagsDeleteDescription: () => 'Excluir uma tag',
  tagCreated: (name: string) => `Tag "${name}" criada com sucesso!`,
  tagUpdated: (name: string) => `Tag "${name}" atualizada com sucesso!`,
  tagDeleted: (id: string | number) => `Tag ${id} excluída com sucesso!`,
  errorInvalidTagId: () => 'ID da tag inválido. Deve ser um número.',
  errorTagNotFound: (id: number) => `Tag ${id} não encontrada.`,
  errorTagNoChanges: () => 'Nenhuma alteração informada. Use --name, --color, --active ou --inactive.',
  errorInvalidColor: () => 'Cor inválida. Use um código hexadecimal de 6 dígitos, ex.: #FF0000.',
  confirmDeleteTag: (name: string, id: string | number) =>
    `Tem certeza de que deseja excluir a tag "${name}" (${id})? (y/N) `,

  // --- Cards ---------------------------------------------------------------------
  cardsManageDescription: () => 'Gerenciar os cartões de crédito',
  cardsListDescription: () => 'Listar todos os cartões de crédito',
  cardsActiveOnlyOption: () => 'Mostrar apenas os cartões ativos',
  cardsNextDue: () => 'Próximo vencimento',
  cardsHeader: (count: number) => `Cartões de Crédito (${count})`,
  cardsInvoiceDescription: () => 'Mostrar os lançamentos da fatura do cartão de crédito',
  cardsAccountOption: () => 'ID do cartão, alias ou nome exato (sem diferenciar maiúsculas/minúsculas)',
  cardsInvoiceMonthOption: () =>
    'Mês da fatura, com vencimento no dia de vencimento do cartão (padrão: fatura atual/próxima)',
  cardsInvoiceJsonOption: () => 'Saída em JSON (uma lista de itens)',
  cardsInvoiceSummaryOption: () =>
    'Apenas o resumo da fatura; com --json, imprime { invoice, entries } em vez da lista',
  cardsFutureDescription: () => 'Mostrar as parcelas futuras do cartão de crédito',
  cardsInvoiceHeader: (name: string, dueDate: string, count: number, total: MoneyText | UnknownValue) =>
    `Fatura de ${name} - ${dueDate} (${count} lançamentos) | Total: ${total}`,
  cardsFutureHeader: (name: string, count: number, total: MoneyText) =>
    `Parcelas Futuras de ${name} (${count} itens) | Total: ${total}`,
  cardsInvoiceCloseDescription: () =>
    'Fechar a fatura atual do cartão (proximoVencimento), como "Fechar fatura" no web, e agendar o pagamento',
  cardsInvoiceCloseFromOption: () => 'Conta que paga a fatura (padrão: a conta de pagamento do cartão)',
  cardsInvoiceCloseDateOption: () => 'Data do pagamento (padrão: o vencimento da fatura)',
  cardsInvoiceCloseNoPaymentOption: () => 'Fechar sem agendar pagamento (valor 0)',
  cardsInvoiceReopenDescription: () =>
    'Reabrir uma fatura fechada, como "Reabrir fatura" no web (padrão: a última fechada; use --month)',
  cardsInvoiceDryRunOption: () => 'Mostrar o que seria gravado sem gravar. Só lê a API e não pede confirmação',
  cardsInvoiceSkipConfirmationOption: () => 'Não pedir confirmação (necessário com --json)',
  invoiceClosePlan: (name: string, id: number, due: string, amount: MoneyText, from: string, date: string) =>
    `Fechar a fatura de ${name} (${id}) com vencimento ${due} e agendar o pagamento de ${amount} da conta ${from} em ${date}`,
  invoiceClosePlanNoPayment: (name: string, id: number, due: string) =>
    `Fechar a fatura de ${name} (${id}) com vencimento ${due}, sem agendar pagamento`,
  invoiceReopenPlan: (name: string, id: number, due: string) => `Reabrir a fatura de ${name} (${id}) com vencimento ${due}`,
  invoiceDryRun: (plan: string) => `Simulação, nada gravado: ${plan}.`,
  confirmInvoiceWrite: (plan: string) => `${plan}? (y/N) `,
  invoiceWriteCancelled: () => 'Gravação cancelada.',
  invoiceCloseDone: (name: string, due: string) => `Fatura de ${name} com vencimento ${due} fechada`,
  invoiceReopenDone: (name: string, due: string) => `Fatura de ${name} com vencimento ${due} reaberta`,
  errorInvoiceCloseMonth: () => 'O fechamento vale só para a fatura atual do cartão, como no web: tire o --month.',
  errorInvoiceCloseNoPayingAccount: (id: number) =>
    `O cartão ${id} não tem conta de pagamento: diga qual conta paga a fatura com --from.`,
  errorInvoiceClosePaidByCard: (id: number) => `A conta ${id} é um cartão de crédito e não pode pagar a fatura.`,
  errorInvoiceAlreadyClosed: (name: string, due: string) => `A fatura de ${name} com vencimento ${due} já está fechada.`,
  errorInvoiceNotClosed: (name: string, due: string) => `A fatura de ${name} com vencimento ${due} não está fechada.`,
  errorInvoiceWriteJsonNeedsSkip: () => '--json não pergunta. Use --dry-run ou --dangerously-skip-confirmation.',
  errorNotCreditCard: (id: number) => `A conta ${id} não é um cartão de crédito`,

  // --- Sync ----------------------------------------------------------------------
  syncManageDescription: () => 'Listar as conexões e solicitar uma sincronização',
  syncListDescription: () => 'Listar as conexões e as contas vinculadas a cada uma',
  syncRunDescription: () =>
    'Solicitar uma sincronização para a conexão que contém uma conta, ou para todas as conexões',
  syncRunAccountArgument: () => 'Identificador da conta (id, alias ou nome exato), ou "all"',
  syncRunYesOption: () => 'Pular a confirmação',
  syncRunJsonOption: () => 'Saída em JSON (requer --yes)',
  syncRunTimeoutOption: () => 'Segundos de espera por um status final depois da sincronização; 0 não espera',
  syncConnectionColumn: () => 'Conexão',
  syncConnectionAccountColumn: () => 'Conta da conexão',
  syncLastUpdateColumn: () => 'Última atualização',
  syncSuspended: () => 'Sincronização suspensa (não carrega transações)',
  syncFinishedWithIssues: (statuses: string) =>
    `Sincronização concluída com problemas: ${statuses}. O extrato pode estar incompleto.`,
  importWarnConnectionOutdated: (id: number) => `A conexão ${id} está OUTDATED; o extrato pode estar incompleto.`,
  importWarnConnectionNotToday: (id: number, when: string) =>
    `A conexão ${id} não foi atualizada hoje (última atualização ${when}); o extrato pode não ter as transações recentes.`,
  importWarnConnectionExecution: (id: number, execution: string) =>
    `A conexão ${id} sincronizou por último com ${execution}; o extrato pode estar incompleto.`,
  importWarnCannotLoadTransactions: (id: number) =>
    `A conexão ${id} não pode carregar as transações desta conta (sincronização suspensa); o extrato pode estar incompleto.`,
  syncSeemsStuck: (id: number, since: string, next: string | null) =>
    `A conexão ${id} parece presa em UPDATING: nenhuma sincronização terminou desde ${since}, e não há ação disponível enquanto ela sincroniza${next === null ? '' : `; próxima tentativa automática: ${next}`}.`,
  syncAlreadyUpdating: (ids: string) =>
    `Nenhuma sincronização solicitada para conexão que já está UPDATING: ${ids}. Execute sync list para acompanhar.`,
  syncNoAccount: () => 'Sem conta',
  syncConnectionsHeader: (count: number) => `Conexões (${count})`,
  syncConfirmationOne: (id: number) =>
    `Solicitar uma sincronização para a conexão ${id}? Cada conector aceita no máximo 3 sincronizações por dia. (y/N) `,
  syncConfirmationMany: (ids: string) =>
    `Solicitar uma sincronização para as conexões ${ids}? Cada conector aceita no máximo 3 sincronizações por dia. (y/N) `,
  errorSyncRequiresYes: () => 'sync run --json requer --yes',
  syncNoConnections: () => 'Nenhuma conexão para sincronizar.',
  syncCancelled: () => 'Sincronização cancelada.',
  syncNone: () => 'nenhuma',
  syncAlreadyUpdated: (reason: string, done: string) => `${reason} Já atualizadas: ${done}.`,
  syncUpdatingOne: (id: string) =>
    `A conexão ${id} está UPDATING. Execute sync list novamente para ver o resultado.`,
  syncUpdatingMany: (ids: string) =>
    `As conexões ${ids} estão UPDATING. Execute sync list novamente para ver o resultado.`,
  errorSyncTimeoutInvalid: (value: string) =>
    `Timeout inválido "${value}": use um número inteiro de segundos, 0 ou mais.`,
  syncWaitingOne: (id: string, seconds: number) =>
    `Aguardando até ${seconds}s pela conexão ${id} terminar a sincronização...`,
  syncWaitingMany: (ids: string, seconds: number) =>
    `Aguardando até ${seconds}s pelas conexões ${ids} terminarem a sincronização...`,
  syncStillUpdatingOne: (id: string, seconds: number) =>
    `Ainda UPDATING após ${seconds}s: conexão ${id}.`,
  syncStillUpdatingMany: (ids: string, seconds: number) =>
    `Ainda UPDATING após ${seconds}s: conexões ${ids}.`,
  syncFinishedOne: (id: string, status: string) => `Sincronização concluída: conexão ${id} ${status}.`,
  syncFinishedMany: (statuses: string) => `Sincronização concluída: ${statuses}.`,
  syncNeedsActionOne: (id: string, status: string) =>
    `A conexão ${id} precisa de ação: ${status}. Execute sync list novamente para ver o resultado.`,
  syncNeedsActionMany: (statuses: string) =>
    `As conexões precisam de ação: ${statuses}. Execute sync list novamente para ver o resultado.`,
  syncFailedOne: (id: string, status: string) =>
    `A sincronização falhou para a conexão ${id}: ${status}. Execute sync list novamente para ver o resultado.`,
  syncFailedMany: (statuses: string) =>
    `A sincronização falhou: ${statuses}. Execute sync list novamente para ver o resultado.`,
  syncTimedOutOne: (id: string, seconds: number) =>
    `A conexão ${id} continua UPDATING após ${seconds}s; sem status final. Execute sync list novamente para ver o resultado.`,
  syncTimedOutMany: (ids: string, seconds: number) =>
    `As conexões ${ids} continuam UPDATING após ${seconds}s; sem status final. Execute sync list novamente para ver o resultado.`,
  errorConnectionsPayload: () => 'GET /v1/integracao/connections não retornou uma lista de conexões',
  errorConnectionMissingId: (id: number) =>
    `A conta ${id} está vinculada a uma conexão que não incluiu o ID dela.`,
  errorAccountWithoutConnection: (id: number) => `A conta ${id} não está vinculada a nenhuma conexão.`,
  errorAccountMultipleConnections: (id: number, connections: string) =>
    `A conta ${id} está vinculada a mais de uma conexão (${connections}).`,
  errorAccountLinkedTwice: (id: number, connectionId: number, accounts: string) =>
    `A conta ${id} está vinculada duas vezes na conexão ${connectionId} (${accounts}).`,

  // --- Aliases -------------------------------------------------------------------
  aliasEntityAccount: () => 'conta',
  aliasEntityCategory: () => 'categoria',
  aliasEntityTag: () => 'tag',
  aliasManageDescription: (entity: string) => `Gerenciar os aliases de ${entity}`,
  aliasAddDescription: (entity: string) => `Adicionar um alias para uma ${entity}`,
  aliasListDescription: (entity: string) => `Listar todos os aliases de ${entity}`,
  aliasRemoveDescription: (entity: string) => `Remover um alias de ${entity}`,
  aliasUpdateDescription: (entity: string) => `Atualizar um alias de ${entity}`,
  aliasIdOption: (entity: string) => `ID da ${entity}`,
  aliasNameOption: () => 'Nome do alias',
  aliasNewNameOption: () => 'Novo nome do alias',
  aliasListHeader: (entity: string, count: number) => `Aliases de ${entity} (${count})`,
  aliasColumn: () => 'Alias',
  aliasNone: () => 'Nenhum alias definido',
  aliasAdded: (name: string, entity: string, id: number) =>
    `Alias "${name}" adicionado para a ${entity} ${id}`,
  aliasUpdated: (name: string, entity: string, id: number) =>
    `Alias atualizado para "${name}" na ${entity} ${id}`,
  aliasRemoved: () => 'Alias removido',
  errorInvalidAliasId: () => 'ID inválido. Deve ser um número.',
  errorAliasExists: (name: string) => `O alias "${name}" já existe`,
  errorAliasIdExists: (id: number, name: string) => `O ID ${id} já tem o alias "${name}"`,
  errorAliasNotFoundForId: (id: number) => `Nenhum alias encontrado para o ID ${id}`,
  errorAliasNotFound: (identifier: string) => `Nenhum alias encontrado para "${identifier}"`,
  errorAliasIdOrName: () => 'Use --id ou --name',
  errorAliasAddFailed: () => 'Falha ao adicionar o alias',
  errorAliasRemoveFailed: () => 'Falha ao remover o alias',
  errorAliasUpdateFailed: () => 'Falha ao atualizar o alias',
};
