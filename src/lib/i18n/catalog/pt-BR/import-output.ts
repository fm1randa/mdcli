/** Import settings output (linking mode, rules, AI, notes), in Brazilian Portuguese. */
export const ptBREntriesImportOutput = {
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
