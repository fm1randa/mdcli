import { groupNouns, summaryGroupingMessages } from '../../summary-grouping.js';

const grouping = summaryGroupingMessages(
  groupNouns(
    { column: 'Categoria', header: 'categoria' },
    { column: 'Mês', header: 'mês' },
    { column: 'Conta', header: 'conta' },
    { column: 'Categoria', header: 'categoria e mês' },
  ),
  (noun, from, to) => `Resumo por ${noun} | ${from} a ${to}`,
);

/** Entries summary and filter, in Brazilian Portuguese. */
export const ptBREntriesSummary = {
  entriesSummaryDescription: () =>
    'Total de receitas e despesas agrupado por categoria (a categoria pai soma as subcategorias), mês ou conta, ou a evolução das categorias mês a mês',
  entriesSummaryByOption: () =>
    'Agrupar por: category, month, account ou category-month. Em category, o total da categoria pai inclui as subcategorias, ' +
    'listadas abaixo dela; --json (own) e --csv (own_*) trazem à parte o valor próprio, sem as subcategorias. ' +
    'category-month é a Evolução por Categoria da web: veja abaixo',
  entriesSummaryHelp: () =>
    [
      '--by category-month (Evolução por Categoria da web):',
      '  - uma linha por categoria e uma coluna por mês, depois Média e Total; receitas e despesas em blocos separados;',
      '  - sem --from, os 12 meses que terminam em --to ou no mês atual;',
      '  - Média = Total dividido por todos os meses do período. Um mês sem lançamento conta como zero, e o mês atual',
      '    e os futuros contam como meses inteiros, com o que já está lançado, pendentes e agendados incluídos;',
      '  - sem --account, entram todas as contas, inclusive as inativas, como na web. Os outros --by somam só as contas',
      '    ativas, então o total deles pode ser diferente deste;',
      '  - sem --regime, visão de caixa;',
      '  - transferências, pagamentos de cartão e projeções de fatura nunca entram (--no-invoices não muda nada);',
      '  - não aceita --keywords, --value nem --include-transfers, que o relatório da web não tem.',
    ].join('\n'),
  entriesEvolutionNote: (months: number) =>
    `Média = Total ÷ ${months} ${months === 1 ? 'mês' : 'meses'} do período, incluindo meses sem lançamento, o atual e os futuros. ` +
    'O total de uma categoria pai inclui as subcategorias.',
  errorEvolutionFilter: (flag: string) =>
    `${flag} não vale com --by category-month: a Evolução por Categoria da web só soma receitas e despesas e não tem esse filtro.`,
  labelAverage: () => 'Média',
  entriesSummaryIncludeTransfersOption: () =>
    'Contar as transferências entre contas (deixadas de fora por padrão)',
  entriesSummaryRegimeOption: () =>
    'Visão dos totais: cash (caixa) ou accrual (competência), como nos relatórios da web',
  summaryRegimeCash: () => 'visão de caixa',
  summaryRegimeAccrual: () => 'visão da competência',
  summaryOwnEntries: (category: string) => `${category} (valor próprio)`,
  entriesSummarySubcategories: () =>
    'O total de uma categoria pai inclui as subcategorias; o total geral conta cada lançamento uma vez.',
  summaryGroupColumn: grouping.summaryGroupColumn,
  entriesSummaryHeader: grouping.entriesSummaryHeader,
  entriesExcludedByCategory: (count: number) =>
    `${count} lançamento${count === 1 ? '' : 's'} deixado${count === 1 ? '' : 's'} de fora por --exclude-category.`,
  entriesSkippedTransfers: (count: number) =>
    `${count} transferência${count === 1 ? '' : 's'} deixada${count === 1 ? '' : 's'} de fora. Use --include-transfers para contá-las.`,
  entriesSkippedPayments: (count: number) =>
    `${count} pagamento${count === 1 ? '' : 's'} de cartão deixado${count === 1 ? '' : 's'} de fora do resumo.`,
  entriesSkippedInvoices: (count: number) =>
    `${count} projeç${count === 1 ? 'ão' : 'ões'} de fatura deixada${count === 1 ? '' : 's'} de fora do resumo.`,
};
