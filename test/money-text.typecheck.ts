// Checked by `bun run typecheck`, never run: each @ts-expect-error fails tsc as "unused" the day a
// message that shows money takes any string again (#492).
import { t } from '../src/lib/i18n/index.js';
import { BRL_SYMBOL, formatCurrency, formatMagnitude } from '../src/utils/currency.js';

declare const total: number;

// src/commands/cards.ts at 0a99bdd^: the copy the lint rule came from (#85), without its colors.
function copiedFormatter(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function refusesMoneyFormattedElsewhere(): string[] {
  return [
    // @ts-expect-error the copy of the formatter, in the two headers cards.ts printed with it.
    t('cardsInvoiceHeader', 'Cartão Teste', '2026-12-10', 1, copiedFormatter(total)),
    // @ts-expect-error a string built outside src/utils/currency.ts.
    t('cardsFutureHeader', 'Cartão Teste', 1, copiedFormatter(total)),
    // @ts-expect-error Intl.NumberFormat, a spelling local/no-raw-currency does not see.
    t('entriesListHeader', 1, new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(total)),
    // @ts-expect-error a string built outside src/utils/currency.ts.
    t('invoiceClosePlan', 'Cartão Teste', 1, '2026-12-10', `R$ ${total}`, 'Conta Teste', '2026-12-10'),
    // @ts-expect-error a string built outside src/utils/currency.ts.
    t('confirmBudgetSet', 'Categoria Teste', 1, total.toFixed(2), '2026-12'),
    // @ts-expect-error a string built outside src/utils/currency.ts.
    t('budgetDryRunSet', 'Categoria Teste', 1, total.toFixed(2), '2026-12'),
    // @ts-expect-error a string built outside src/utils/currency.ts.
    t('budgetSetDone', 'Categoria Teste', 1, total.toFixed(2), '2026-12'),
    // @ts-expect-error a string built outside src/utils/currency.ts.
    t('importStatementSummary', '2026-12-01', '2026-12-31', total.toFixed(2)),
  ];
}

export function acceptsTheOwner(): string[] {
  return [t('importStatementSummary', '-', '-', '-'), t('entriesListHeader', 1, formatCurrency(total, BRL_SYMBOL)), t('entriesListHeader', 1, formatMagnitude(total, BRL_SYMBOL))];
}
