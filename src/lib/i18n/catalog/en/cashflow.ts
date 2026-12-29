import type { ptBRCashFlow as SectionType } from '../pt-BR/cashflow.js';

/** Cash flow, in English. */
export const enCashFlow: typeof SectionType = {
  cashflowDescription: () => 'Cash flow: inflows, outflows, result and accumulated balance per period',
  cashflowByOption: () =>
    'Group by: day, month or year (default, as on the web: day under one month, year from 24 months on, month otherwise)',
  cashflowPendingOption: () => 'Also count pending entries (overdue and not confirmed), which the web leaves out by default',
  cashflowHelp: () =>
    [
      'Columns, as in the web\'s Fluxo de Caixa report:',
      '  Opening balance  the accounts\' balance on the day before the period',
      '  Inflows          income and transfers received',
      '  Outflows         expenses and transfers sent',
      '  Result           inflows + outflows (outflows are negative)',
      '  Balance          opening balance + results up to the end of the row',
      '',
      'Adds up the accounts with an available balance and the payable and receivable ones.',
      'Scheduled entries and projected invoices count, so future periods are a projection.',
      'Card purchases do not count one by one: only the invoice, or its payment, leaves the account.',
      'A transfer between two of these accounts is an inflow and an outflow, and keeps the balance.',
    ].join('\n'),
  cashflowHeader: (from, to) => `Cash flow ${from} → ${to}`,
  cashflowPeriod: () => 'Period',
  cashflowIncome: () => 'Inflows',
  cashflowExpenses: () => 'Outflows',
  cashflowNet: () => 'Result',
  cashflowBalance: () => 'Balance',
  cashflowOpening: () => 'Opening balance',
  errorInvalidCashflowBy: (value) => `Invalid --by "${value}". Use day, month, or year.`,
};
