/** Import output, in Brazilian Portuguese. */
export const ptBREntriesImportOutput = {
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
  importStatementSummary: (start: string, end: string, balance: string) =>
    `Extrato de ${start} a ${end}, saldo ${balance}`,
  importCounts: (imported: number, conciliated: number, rejected: number, skipped: number) =>
    `Importar ${imported}, conciliar ${conciliated}, rejeitar ${rejected}, pular ${skipped}.`,
  importNewEntriesHeader: () => 'Novos lançamentos',
  importLinkedEntriesHeader: () => 'Lançamentos vinculados',
  importRejectedHeader: () => 'Rejeitados',
  importSkippedHeader: () => 'Pulados',
  importSkipReasonDuplicate: () => 'duplicado',
  importSkipReasonPlan: () => 'planejado',
  importDryRunNote: () => 'Simulação: nada foi gravado.',
  importReconciledKeepsFields: (prefix: string, entryId: number) =>
    `${prefix} (lançamento ${entryId}) já está conciliado: ` +
    'o app web só sobrescreve lançamentos não conciliados, então ele mantém seus campos.',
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
  errorPrefixNeedsOne: (flag: string) => `${flag} precisa de pelo menos um prefixo.`,
  errorEntryIdNotEntry: (input: number | string) =>
    `o lançamento ${input} não é um ID de lançamento (um número inteiro de 1 a ${Number.MAX_SAFE_INTEGER}).`,
  errorImportTransferCategory: (name: string, id: number) =>
    `A categoria "${name}" (${id}) é uma categoria de transferência. --ids não cria transferências: use --plan com "transferAccount" ou --edit com "-> <conta>".`,
  errorSelectedTwice: (label: string, first: string, second: string) =>
    `${label}: selecionado duas vezes (${first} e ${second}).`,
  errorEntryAlreadyRecords: (id: number) =>
    `o lançamento ${id} já o registra (vinculado automaticamente). Use conciliate, ou pule-o.`,
  errorEntryNotCandidate: (entryId: number, known: string) =>
    `o lançamento ${entryId} não é candidato (${known}).`,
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
  // --- Import settings (linking mode, rules, AI, notes) -----------------------------
  importAutoLinkOption: () =>
    'Conciliação automática nesta execução: never (nunca), same-day (mesma data), 1-day (até ±1 dia) ou 2-days (até ±2 dias). Padrão: a preferência salva',
  importRulesOption: () => 'Ligar a classificação por regra nesta execução, ignorando a preferência salva',
  importNoRulesOption: () =>
    'Desligar a classificação por regra nesta execução (sem categoria, descrição, tags ou transferência da regra; desliga também a IA)',
  importAiOption: () => 'Ligar a sugestão de categoria por IA nesta execução, ignorando a preferência salva',
  importNoAiOption: () => 'Desligar a sugestão de categoria por IA nesta execução',
  importNotesOption: () =>
    'Salvar a descrição original do banco como observações nesta execução (exige o campo Observações ligado na conta)',
  importNoNotesOption: () => 'Não salvar a descrição original como observações nesta execução',
  errorAutoLinkMode: (input: string, modes: string) => `--auto-link inválido: "${input}". Use um de: ${modes}.`,
  importAutoLinkNever: () => 'nunca',
  importAutoLinkSameDay: () => 'mesma data',
  importAutoLink1Day: () => 'até ±1 dia',
  importAutoLink2Days: () => 'até ±2 dias',
  importSettingAutoLink: (mode: string, origin: string) => `Conciliação automática: ${mode}${origin}.`,
  importSettingRulesOn: (origin: string) => `Classificação por regra ligada${origin}.`,
  importSettingRulesOff: (origin: string) =>
    `Classificação por regra desligada${origin}: sem categoria, descrição, tags ou transferência da regra.`,
  importSettingAiOn: (origin: string) => `Sugestão por IA ligada${origin}.`,
  importSettingAiOff: (origin: string) => `Sugestão por IA desligada${origin}.`,
  importSettingAiNeedsRules: (origin: string) =>
    `Sugestão por IA ligada${origin}, mas não usada: o app web só pede à IA com a classificação por regra ligada.`,
  importSettingNotesOn: (origin: string) =>
    `Salvar descrição original como observações ligado${origin}.`,
  importSettingNotesOff: (origin: string) =>
    `Salvar descrição original como observações desligado${origin}.`,
  importSettingFlagOrigin: () => ' (flag desta execução)',
};
