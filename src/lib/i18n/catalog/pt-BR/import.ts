/** Import, in Brazilian Portuguese. */
import type { MoneyText } from '../../../../types/index.js';

export const ptBRImport = {
  // --- Import --------------------------------------------------------------------
  importCommandDescription: () => 'Listar e importar transações bancárias de uma conexão bancária',
  importListDescription: () => 'Listar as transações bancárias de uma conta',
  importAccountOption: () =>
    'ID da conta, alias ou nome exato (sem diferenciar maiúsculas/minúsculas)',
  importSinceHelp: () =>
    'Carregar o extrato completo a partir desta data (AAAA-MM-DD, no máximo 90 dias atrás), já importado ou não. ' +
    'Padrão: as novas transações bancárias que a conexão informa; sem elas, o extrato desde a última data de ' +
    'extrato da conta (ou 90 dias atrás, se for anterior), como o botão de importação do app web',
  importSearchFromHelp: () =>
    'Data mais antiga dos candidatos (AAAA-MM-DD). Padrão: dois dias antes do início do extrato',
  importSearchToHelp: () =>
    'Data mais recente dos candidatos (AAAA-MM-DD). Padrão: dois dias depois do fim do extrato',
  importNotes: () =>
    '\nSem --since, as novas transações bancárias que a conexão informa (o resumo dela, o selo de importação do app web)\n' +
    'são carregadas. Uma conexão lida sem uma sincronização raramente tem resumo; sem ele, o extrato é\n' +
    'carregado a partir da data padrão do diálogo de importação do app web: a última data de extrato da conta, ou 90 dias atrás\n' +
    'se for anterior ou estiver ausente. --since carrega o extrato a partir de outra data.\n' +
    '\nSozinha, cada transação bancária é vinculada a no máximo um lançamento existente (entry), como o app web faz:\n' +
    'mesmo valor; primeiro um lançamento na data do banco, depois no dia anterior, no dia seguinte, 2 dias antes,\n' +
    '2 dias depois (até onde a preferência de conciliação automática ou --auto-link permite; never não vincula nada\n' +
    'nem marca como já conciliado, como o app web, então a listagem volta a oferecer o que já foi conciliado);\n' +
    'primeiro o mesmo número de documento. Lançamentos conciliados não são listados como candidatos e são\n' +
    'vinculados apenas no mesmo dia, mas --plan ("entry") e --edit (conciliate <prefixo> <entryId>)\n' +
    'ainda podem nomear um. Num cartão de crédito, os candidatos são a fatura inteira da próxima data de vencimento\n' +
    '(proximoVencimento), sem janela de datas; um cartão sem ela não pode ser importado.\n' +
    'À mão, --plan ("entries") e --edit (conciliate <prefixo> <id>,<id>) vinculam vários lançamentos da\n' +
    'janela de busca a uma transação bancária quando a soma dos valores é o valor do banco (o agrupar do app web).\n' +
    'Depois disso a transação é registrada pelo agrupado conciliado, de mesma data e valor: ela aparece como já conciliada,\n' +
    'com a ação skip, e o agrupado não pode ser vinculado de novo. Se a correspondência está errada, use --auto-link never\n' +
    'junto com --ids só nessa transação: o resto do lote, em outra execução, mantém o vínculo automático. Não deixe never\n' +
    'como preferência fixa: o que já foi registrado volta a aparecer como novo.\n' +
    'Um agrupado não conciliado de mesma data e valor só gera um aviso (unreconciledGroups no --json): a transação continua\n' +
    'nova, e importá-la pode duplicar o que ele registra.\n' +
    'O lançamento vinculado fica com o valor do banco, com ou sem --overwrite. Só num cartão os valores podem ser\n' +
    'diferentes; o run avisa quando o valor muda.\n' +
    '\nAs sugestões de IA vêm do servidor e podem variar entre execuções; fixe a categoria com\n' +
    '--category, --plan ou --edit.',
  importRunDescription: () =>
    'Importar as transações bancárias selecionadas de uma conta (pergunta y/N antes de gravar)',
  importIdsOption: () =>
    'Prefixos de integrationId separados por vírgula a importar com --category',
  importCategoryOption: () =>
    'ID da categoria, alias ou nome exato para cada item de --ids',
  importRejectOption: () =>
    'Prefixos de integrationId separados por vírgula para marcar como não importados',
  importPlanOption: () =>
    'Arquivo JSON com uma ação por transação bancária (import, conciliate, reject, skip); "transferAccount" importa como transferência; "notes" troca as observações; "tags" troca as tags',
  importEditOption: () =>
    'Escolher a ação, a categoria, a descrição, as observações e as tags de cada transação bancária no $EDITOR',
  importIncludeDuplicatesOption: () =>
    'Importar duplicatas em vez de pulá-las (--ids; --edit as abre como import)',
  importOverwriteOption: () =>
    'Atualizar os lançamentos vinculados não conciliados com o extrato (contato, categoria, centro de custo, projeto, tags e número do documento)',
  importNoOverwriteOption: () =>
    'Forçar a sobrescrita desligada nesta execução, ignorando a preferência salva',
  importFillDescriptionOption: () =>
    'Preencher a descrição vazia de lançamentos vinculados com a do extrato',
  importNoFillDescriptionOption: () =>
    'Forçar o preenchimento de descrição desligado nesta execução, ignorando a preferência salva',
  importDryRunOption: () => 'Mostrar o que seria importado sem gravar nada',
  importYesOption: () => 'Pular a confirmação',
  importJsonOption: () => 'Saída em JSON (requer --yes ou --dry-run)',
  errorConnectionMissingAccountId: (accountId: number, connectionId: number) =>
    `A conta ${accountId} está vinculada à conexão ${connectionId}, que não incluiu o ID da conta da conexão.`,
  errorCardSearchWindow: () =>
    'Um cartão de crédito não aceita janela de busca: os candidatos vêm da fatura do cartão. Tire --search-from e --search-to.',
  errorCardSearchWindowPlan: () =>
    'Um cartão de crédito não aceita janela de busca: os candidatos vêm da fatura do cartão. O "search" do plano traz datas; deixe "from" e "to" como null ou tire o "search".',
  errorImportRequiredFields: (settings: string) =>
    `As configurações de utilização da conta exigem campos que a importação não preenche (${settings}); o web também não importa este lançamento. Desligue a exigência em Configurações > Campos obrigatórios no web, ou registre-o com entries create.`,
  errorSearchStartAfterEnd: (from: string, to: string) =>
    `O início da busca (${from}) é depois do fim da busca (${to}).`,
  importNothingNew: (since: string) => `Nenhuma transação bancária desde ${since}.`,
  importNothingNewHint: (floor: string) =>
    ` Para buscar mais para trás, use --since <AAAA-MM-DD> (${floor} ou depois).`,
  importRunNothingNew: (since: string) =>
    `Nenhuma transação bancária desde ${since}. Repita o --since que usou no "entries import list" para carregar essas transações.`,
  importCandidateLinked: (id: number) => `${id} (vinculado)`,
  importCandidateAlreadyConciliated: (id: number | string) => `${id} (já conciliado)`,
  importListSummaryHeader: (count: number, start: string, end: string) =>
    `Novas transações bancárias (${count}), extrato de ${start} a ${end}`,
  importListStatementHeader: (count: number, since: string) =>
    `Transações bancárias (${count}) desde ${since}`,
  warningAiUnavailable: () =>
    'As sugestões de categoria por IA estão indisponíveis. Apenas as regras aprendidas foram aplicadas.',
  errorCardNoDueDate: (id: number) =>
    `O cartão ${id} não tem próxima data de vencimento no Meu Dinheiro, então não há fatura atual onde encontrar lançamentos correspondentes. ` +
    'Defina o vencimento do cartão no app web (edite o cartão) e execute a importação novamente.',
  errorInvoiceNoLancamentos: (id: number, due: string) =>
    `GET /v1/cartoes/${id}/fatura/${due} não retornou lancamentos`,
  errorStatementOriginSummary: () => 'Resumo das conexões (GET /v1/integracao/connections)',
  errorStatementOriginStatement: (connectionAccount: number) => `GET /v1/integracao/account/${connectionAccount}/transactions`,
  errorStatementDidNotReturnStatement: (origin: string) => `${origin} não retornou um extrato`,
  errorStatementDidNotReturnLancamentos: (origin: string) =>
    `${origin} não retornou lancamentos`,
  importEditCandidates: (prefix: string) => `# candidatos ${prefix}`,
  importEditLeftOut: (list: string) =>
    `# Deixados de fora (sem id, data ou valor do banco): ${list}`,
  importEditImportFor: (name: string, start: string, end: string) =>
    `# Importação para ${name}, extrato de ${start} a ${end}.`,
  importEditCommandsHeader: () => '# Comandos:',
  importEditImportCommand: () =>
    '#   import <prefixo> <data> <valor> <categoria> | <descrição>   criar um lançamento',
  importEditConciliateCommand: () =>
    '#   conciliate <prefixo> [<entryId>[,<entryId>...]] <data> <valor> <categoria> | <descrição>   vincular a lançamentos existentes (vários: a soma é o valor do banco)',
  importEditReconciledNote: () =>
    '#     Lançamentos conciliados não são listados como candidatos, mas o id deles ainda pode ser escrito aqui.',
  importEditSkipCommand: () => '#   skip <prefixo> ...     deixar para depois',
  importEditRejectCommand: () => '#   reject <prefixo> ...   marcar como não importado',
  importEditDateValueNote: () =>
    '# A data e o valor absoluto devem ser os do banco; inverter o sinal é permitido.',
  importEditCommentsNote: () =>
    '# Linhas começando com # são comentários. Remova todas as linhas de comando para cancelar.',
  importEditExpectedLine: (where: string) =>
    `${where}: esperado "<comando> <prefixo> <data> <valor> <categoria> | <descrição>".`,
  importEditUnknownCommand: (where: string, command: string, actions: string) =>
    `${where}: comando desconhecido "${command}". Use ${actions}.`,
  importEditOnlyConciliateEntryId: (id: string) =>
    `${id}: só conciliate aceita um ID de lançamento.`,
  importEditDateMustBeBankDate: (id: string, date: string) =>
    `${id}: a data deve ser a do banco, ${date}.`,
  importEditValueNotNumber: (id: string, value: string) =>
    `${id}: o valor ${value} não é um número.`,
  importEditMoreThanOneLine: (id: string) => `${id}: tem mais de uma linha de comando.`,
  importEditLine: (line: number) => `Linha ${line}`,
  importEditPrefixFlag: (where: string) => `${where}: prefixo`,
  importPrefixNoMatch: (flag: string, prefix: string) =>
    `${flag} ${prefix} não corresponde a nenhuma transação bancária.`,
  importPrefixManyMatches: (flag: string, prefix: string, count: number) =>
    `${flag} ${prefix} corresponde a ${count} transações bancárias. Use um prefixo mais longo.`,
  errorEditorRequired: () =>
    '--edit precisa de $EDITOR (ex.: EDITOR=vim). Nada foi gravado.',
  errorEditUnchangedInvalid: (errors: string) =>
    `O arquivo não foi alterado e continua inválido. Nada foi gravado.\n${errors}`,
  errorCouldNotRunEditor: (editor: string, message: string) =>
    `Não foi possível executar $EDITOR (${editor}): ${message}. Nada foi gravado.`,
  errorEditorStopped: (editor: string, how: string) =>
    `$EDITOR (${editor}) ${how}. Nada foi gravado.`,
  editorStoppedBySignal: (signal: string) => `foi interrompido por ${signal}`,
  editorExitedWithCode: (status: number) => `saiu com o código ${status}`,
  errorCannotReadPlanFile: (path: string, message: string) =>
    `Não foi possível ler o arquivo --plan ${path}: ${message}`,
  errorPlanInvalidJson: (message: string) =>
    `O arquivo --plan não é um JSON válido: ${message}`,
  errorPlanNotObject: () => 'o arquivo deve ser um objeto JSON com "transactions".',
  errorPlanUnknownKey: (key: string) =>
    `chave desconhecida ${key} no arquivo --plan.`,
  errorPlanTransactionsMustBeList: () => '"transactions" deve ser uma lista.',
  errorPlanEmpty: () => '"transactions" está vazio. Não existe "importar tudo".',
  errorPlanIdMustBeString: () => '"id" deve ser um prefixo ou uma string UUID.',
  errorPlanActionOneOf: (actions: string) => `"action" deve ser uma de ${actions}.`,
  errorPlanCategory: () =>
    '"category" deve ser um ID de categoria, alias ou nome.',
  errorPlanValue: () => '"value" deve ser um número.',
  errorPlanDescription: () => '"description" deve ser uma string.',
  errorPlanEntry: () => '"entry" deve ser um ID de lançamento numérico.',
  errorPlanEntryOnlyConciliate: () => '"entry" só vale para conciliate.',
  errorPlanAccount: () => '"account" deve ser um objeto com "id" numérico.',
  errorPlanSince: () => '"since" deve ser uma data de calendário (AAAA-MM-DD) ou null.',
  errorPlanSearch: () =>
    '"search" deve ser um objeto { "from", "to" } com datas de calendário (AAAA-MM-DD) ou null.',
  errorPlanAccountMismatch: (plan: string, run: string) =>
    `o plano é da conta ${plan}, mas o run é da conta ${run}.`,
  errorPlanCategoryRequired: () => '"category" é obrigatório para import.',
  errorInvalidPlanFile: (problems: string) =>
    `Arquivo --plan inválido. Nada foi importado.\n${problems}`,
  errorNothingImported: (problems: string) =>
    `Nada foi importado. Corrija a seleção:\n${problems}`,
  importNoBankDate: () => 'o banco não enviou uma data.',
  importZeroValue: () => 'o valor é zero.',
  errorWrittenValue: (value: number, bankValue: number) =>
    `o valor ${value} não é o valor do banco (${bankValue}). Só o sinal pode mudar.`,
  importNoCategory: () => 'está sem categoria.',
  importNoBankValue: () => 'o banco não enviou um valor.',
  errorCategoryExpenseNegative: (name: string) =>
    `a categoria "${name}" é uma despesa, então o valor deve ser negativo.`,
  errorCategoryIncomePositive: (name: string) =>
    `a categoria "${name}" é uma receita, então o valor deve ser positivo.`,
  errorCategoryIsTransfer: (name: string) =>
    `a categoria "${name}" é uma transferência: informe a outra conta em "transferAccount" (--plan) ou com "-> <conta>" (--edit).`,
  importDryRunHeader: (name: string, connectionAccount: number) =>
    `Simulação de importação para ${name} (conta da conexão ${connectionAccount})`,
  importRunHeader: (name: string, connectionAccount: number) =>
    `Importação para ${name} (conta da conexão ${connectionAccount})`,
  importStatementSummary: (start: string, end: string, balance: MoneyText | '-') =>
    `Extrato de ${start} a ${end}, saldo ${balance}`,
  importCounts: (imported: number, conciliated: number, rejected: number, skipped: number) =>
    `Importar ${imported}, conciliar ${conciliated}, rejeitar ${rejected}, pular ${skipped}.`,
  importNewEntriesHeader: () => 'Novos lançamentos',
  importLinkedEntriesHeader: () => 'Lançamentos vinculados',
  importRejectedHeader: () => 'Rejeitados',
  importSkippedHeader: () => 'Pulados',
  importSkipReasonDuplicate: () => 'duplicado',
  importSkipReasonConciliated: () => 'já conciliado',
  importSkipReasonPlan: () => 'planejado',
  importDryRunNote: () => 'Simulação: nada foi gravado.',
  importReconciledKeepsFields: (prefix: string, entryId: number) =>
    `${prefix} (lançamento ${entryId}) já está conciliado: ` +
    `o app web só sobrescreve lançamentos não conciliados, então ele mantém ${ptBRImport.importOverwriteFields()}.`,
  importOverwrittenHeader: () => 'Sobrescritos pelo banco',
  importOverwriteOn: (fields: string, origin: string) =>
    `Sobrescrita ligada${origin}: os lançamentos vinculados que não estão conciliados recebem ${fields} da transação bancária.`,
  importOverwriteOff: (fields: string, origin: string) =>
    `Sobrescrita desligada${origin}: os lançamentos vinculados mantêm ${fields}; ` +
    'com ela ligada, os que não estão conciliados receberiam os da transação bancária.',
  importOverwriteFields: () =>
    'contato, categoria, centro de custo, projeto, tags e número do documento',
  importOverwritePreferenceOrigin: () => ' (sua preferência no app web)',
  importOverwriteDefaultOrigin: () => ' (padrão do app web)',
  importFillDescriptionOn: (origin: string) =>
    `Preencher descrições vazias ligado${origin}: um lançamento vinculado sem descrição recebe a da transação bancária.`,
  importFillDescriptionOff: (origin: string) =>
    `Preencher descrições vazias desligado${origin}: os lançamentos vinculados mantêm sua descrição.`,
  errorImportJsonRequires: () => 'entries import run --json requer --yes ou --dry-run',
  importNothingToDo: () =>
    'Nada a fazer: o arquivo não tem linhas de comando. Nada foi gravado.',
  importNothingNewWritten: (message: string) => `${message} Nada foi gravado.`,
  confirmImport: () => 'Gravar esta importação no Meu Dinheiro? (y/N) ',
  importCancelled: () => 'Importação cancelada. Nada foi gravado.',
  importWritten: (name: string) => `Importação gravada para ${name}.`,
  errorPlanDoesNotCombineWithEdit: () => '--plan não se combina com --edit.',
  errorFlagDoesNotCombine: (flag: string, source: string) =>
    `${flag} não se combina com ${source}. Todas as escolhas vão no arquivo ${source}.`,
  errorCategoryOnlyIds: () => '--category só se aplica a --ids.',
  errorIdsNeedsCategory: () =>
    '--ids precisa de -c, --category: todo lançamento que a importação cria tem uma categoria.',
  errorNothingSelected: (listCommand: string) =>
    'Nada selecionado. Use --ids com --category, --reject, --plan ou --edit. Não existe "importar tudo". ' +
    `Para ver o que seria importado, com as categorias e ações sugeridas, use: ${listCommand}`,
  errorPrefixInBoth: (prefix: string) => `${prefix} está em --ids e em --reject.`,
  errorSelectedByBoth: (prefix: string) =>
    `${prefix} foi selecionado por --ids e por --reject.`,
  errorRowAlreadyPlaced: (label: string) =>
    `${label} já está nesta importação. Uma transação bancária só pode ser importada, vinculada, rejeitada ou pulada.`,
  errorPrefixNeedsOne: (flag: string) => `${flag} precisa de pelo menos um prefixo.`,
  errorEntryIdNotEntry: (input: number | string) =>
    `o lançamento ${input} não é um ID de lançamento (um número inteiro de 1 a ${Number.MAX_SAFE_INTEGER}).`,
  errorImportTransferCategory: (name: string, id: number) =>
    `A categoria "${name}" (${id}) é uma categoria de transferência. --ids não cria transferências: use --plan com "transferAccount" ou --edit com "-> <conta>".`,
  errorSelectedTwice: (label: string, first: string, second: string) =>
    `${label}: selecionado duas vezes (${first} e ${second}).`,
  errorEntryAlreadyRecords: (id: number) =>
    `o lançamento ${id} já o registra (vinculado automaticamente). Use conciliate, pule-o, ou rode com --auto-link never se o vínculo está errado.`,
  errorEntryNotCandidate: (entryId: number, known: string, search: string) =>
    `o lançamento ${entryId} não é candidato (${known}). ${search}`,
  importSearchWindowUsed: (from: string, to: string) =>
    `Esta execução buscou candidatos de ${from} a ${to}. Para buscar em outro período, rode com --since <data da listagem> e/ou --search-from/--search-to, ou passe a saída de "entries import list --json" como --plan.`,
  importSearchWindowNone: () =>
    'Esta execução não teve janela de busca por datas (num cartão, os candidatos vêm da fatura). Para carregar outro extrato, rode com --since <data da listagem> (fora de cartão, também --search-from/--search-to), ou passe a saída de "entries import list --json" como --plan.',
  importNoCandidates: () => 'ele não tem candidatos',
  importCandidatesList: (ids: string) => `candidatos: ${ids}`,
  errorNoEntryMatches: () =>
    'nenhum lançamento corresponde, então não há o que vincular.',
  errorEntriesMayMatch: (count: number, ids: string, hint: string) =>
    `${count} lançamento${count === 1 ? '' : 's'} pode${count === 1 ? '' : 'm'} corresponder (${ids}), nenhum vinculado automaticamente. ${hint}`,
  importEntryHintEdit: (prefix: string) =>
    `Escreva o que vincular: conciliate ${prefix} <entryId> ...`,
  importEntryHintPlan: () => 'Diga qual com "entry".',
  errorEarliestStart: (floor: string) =>
    `A data inicial mais antiga é ${floor}. Transações bancárias só podem ser carregadas dos últimos 90 dias.`,
  errorLatestStart: (day: string) => `A data inicial mais recente é hoje (${day}).`,
  errorMarkImportedFailed: (message: string) => `markImported falhou: ${message}`,
  errorPagesWritten: (message: string, index: number, total: number) =>
    `${message} Páginas gravadas antes da falha: ${index} de ${total}.`,
  errorBankTransactionNoDate: (id: string) => `A transação bancária ${id} não tem data.`,
  importEditTransferCommand: () =>
    '#   import <prefixo> <data> <valor> <categoria> -> <conta> | <descrição>   criar uma transferência com <conta>',
  importEditTransferAccountMissing: (id: string) => `${id}: falta a conta depois de "->".`,
  errorPlanTransferAccount: () => '"transferAccount" deve ser um ID de conta, alias ou nome.',
  errorTransferNeedsTransferCategory: (name: string) =>
    `uma transferência precisa de uma categoria de transferência, e "${name}" não é.`,
  errorImportTransferCard: () =>
    'com cartão de crédito, a importação só grava pagamento de fatura: uma saída (valor negativo) no extrato da conta que paga, para o cartão. Use o app web para outra transferência.',
};
