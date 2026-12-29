/** Cash flow, in Brazilian Portuguese. The English catalog is typed by this one. */
export const ptBRCashFlow = {
  cashflowDescription: () => 'Fluxo de caixa: entradas, saídas, resultado e saldo acumulado por período',
  cashflowByOption: () =>
    'Agrupar por: day, month ou year (padrão, como no web: day em menos de um mês, year a partir de 24 meses, month no resto)',
  cashflowPendingOption: () => 'Conta também os lançamentos pendentes (vencidos e não confirmados), que o web deixa de fora por padrão',
  cashflowHelp: () =>
    [
      'Colunas, como no relatório Fluxo de Caixa do web:',
      '  Saldo anterior   saldo das contas na véspera do período',
      '  Entradas         receitas e transferências recebidas',
      '  Saídas           despesas e transferências enviadas',
      '  Resultado        entradas + saídas (as saídas são negativas)',
      '  Saldo acumulado  saldo anterior + resultados até o fim da linha',
      '',
      'Soma as contas de saldo disponível e as de contas a pagar e a receber. Inclui os',
      'lançamentos agendados e as faturas projetadas, então os períodos futuros são projeção.',
      'As compras do cartão não contam uma a uma: só a fatura ou o pagamento dela sai da conta.',
      'Transferência entre duas dessas contas aparece como entrada e saída, sem mudar o saldo.',
    ].join('\n'),
  cashflowHeader: (from: string, to: string) => `Fluxo de caixa ${from} → ${to}`,
  cashflowPeriod: () => 'Período',
  cashflowIncome: () => 'Entradas',
  cashflowExpenses: () => 'Saídas',
  cashflowNet: () => 'Resultado',
  cashflowBalance: () => 'Saldo acumulado',
  cashflowOpening: () => 'Saldo anterior',
  errorInvalidCashflowBy: (value: string) => `--by inválido "${value}". Use day, month ou year.`,
};
