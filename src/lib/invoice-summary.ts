import type { NormalizedInvoiceSummary } from '../types/index.js';
import type { InvoiceToShow } from './api/cards.js';
import type { ReadAccount } from './api/registry-contract.js';
import { whenKnown, type Decoded, type UnknownValue } from './unknown-value.js';

const day = (value: string | null | undefined | UnknownValue): string | null | UnknownValue =>
  whenKnown(value, (date) => date?.slice(0, 10) ?? null);

/**
 * The summary the web shows beside the invoice items, from resumo (field names
 * from md.js, resumo.setParams). Both the text summary and --json --summary
 * read it, so they cannot disagree.
 */
export function normalizeInvoiceSummary({ bill, dueDate, summary: resumo }: InvoiceToShow, account: Pick<ReadAccount, 'limite'>): Decoded<NormalizedInvoiceSummary & { total: number }> {
  return {
    id: bill.id ?? null,
    closed: whenKnown(bill.id, (id) => id !== undefined),
    dueDate: day(resumo.vencimento ?? dueDate),
    closingDate: day(resumo.fechamento ?? bill.fechamento),
    previousInvoice: resumo.valorFaturaAnterior ?? null,
    paid: resumo.pagamentosConf ?? null,
    scheduledPayments: resumo.pagamentosAgen ?? null,
    expenses: resumo.despesas ?? null,
    income: resumo.receitas ?? null,
    total: resumo.totalFatura ?? bill.valor,
    toPay: resumo.totalPagar ?? null,
    reconciled: resumo.conciliado ?? null,
    unreconciled: resumo.nconciliado ?? null,
    limit: account.limite ?? null,
    available: resumo.disponivel ?? null,
  };
}
