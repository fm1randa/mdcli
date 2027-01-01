import { Command } from 'commander';
import chalk from 'chalk';
import { logger } from '../utils/logger.js';
import { action, exitWithError } from '../utils/action.js';
import { t } from '../lib/i18n/index.js';
import { fetchAccounts, normalizeCard, isActiveAccount, isCreditCard, fetchInvoiceToShow, normalizeCardEntries, fetchCardFuture, normalizeCardInstallments } from '../lib/api.js';
import { resolveCardOrExit } from './card-account.js';
import { closeInvoiceAction, reopenInvoiceAction } from './cards-invoice-write.js';
import { formatCurrency } from '../utils/currency.js';
import { loadCurrencySymbol, loadCurrencySymbols } from '../lib/currencies.js';
import { cell, truncate } from '../utils/text.js';
import { cardDueAnchor, displayDueDate } from './entries/card-invoice.js';
import { dueDateInMonth, parseInvoiceMonth } from '../lib/dates.js';
import { normalizeInvoiceSummary } from '../lib/invoice-summary.js';
import { UnknownValue, whenKnown, type Decoded } from '../lib/unknown-value.js';
import type { NormalizedInvoiceSummary } from '../types/index.js';
import { newTable } from '../utils/table.js';

function formatStatus(active: boolean, closed: boolean): string {
  if (closed) return chalk.red(t('statusClosed'));
  return active ? chalk.green(t('statusActive')) : chalk.gray(t('statusInactive'));
}

async function listAction(options: { json?: boolean; active?: boolean }): Promise<void> {
  const response = await fetchAccounts();
  const allAccounts = response.items;
  
  let creditCards = allAccounts.filter(isCreditCard);

  if (options.active) {
    creditCards = creditCards.filter(isActiveAccount);
  }

  if (options.json) {
    const normalized = creditCards.map((card) => ({ ...normalizeCard(card), ...displayDueDate(card) }));
    console.log(JSON.stringify(normalized, null, 2));
    return;
  }

  const symbolOf = await loadCurrencySymbols(creditCards.map((card) => card.moeda));
  const table = newTable({
    head: [t('labelId'), t('labelName'), t('labelBank'), t('labelLimit'), t('cardsNextDue'), t('labelStatus')],
    style: { head: ['cyan'] },
  });

  for (const card of creditCards) {
    table.push([
      card.id.toString(),
      card.nome,
      cell(whenKnown(card.banco, (bank) => bank?.nome)),
      cell(card.limite || null, (limit) => formatCurrency(limit, symbolOf(card.moeda))),
      cell(displayDueDate(card).nextDueDate),
      formatStatus(card.status, card.encerrada),
    ]);
  }

  logger.header(t('cardsHeader', creditCards.length));
  console.log(table.toString());
}

export const cardsCommand = new Command('cards')
  .description(t('cardsManageDescription'));

cardsCommand
  .command('list')
  .description(t('cardsListDescription'))
  .option('--json', t('jsonOption'))
  .option('--active', t('cardsActiveOnlyOption'))
  .action(action(listAction));

interface SummaryRow {
  label: string;
  value: string;
}

/** Text rows of the invoice summary; a field the API leaves out is not shown. */
function invoiceSummaryRows(summary: Decoded<NormalizedInvoiceSummary>, symbol: string): SummaryRow[] {
  const rows: Array<[string, string | number | UnknownValue | null]> = [
    [t('labelDueDate'), summary.dueDate],
    [t('labelClosingDate'), summary.closingDate],
    [t('labelPreviousInvoice'), summary.previousInvoice],
    [t('labelPaid'), summary.paid],
    [t('labelScheduledPayments'), summary.scheduledPayments],
    [t('labelExpenses'), summary.expenses],
    [t('labelIncome'), summary.income],
    [t('labelInvoiceTotal'), summary.total],
    [t('labelToPay'), summary.toPay],
    [t('statusReconciled'), summary.reconciled],
    [t('labelUnreconciled'), summary.unreconciled],
    [t('labelLimit'), summary.limit],
    [t('labelAvailable'), summary.available],
  ];
  return rows.flatMap(([label, value]) => {
    if (typeof value === 'string' || value instanceof UnknownValue) return [{ label, value: String(value) }];
    if (typeof value === 'number') return [{ label, value: formatCurrency(value, symbol) }];
    return [];
  });
}

function printInvoiceSummary(rows: SummaryRow[]): void {
  const width = Math.max(...rows.map((row) => row.label.length));
  for (const row of rows) {
    console.log(`  ${chalk.cyan(row.label.padEnd(width))}  ${row.value}`);
  }
}

const INVOICE_DESCRIPTION_WIDTH = 40;
const INVOICE_COL_WIDTHS = [12, INVOICE_DESCRIPTION_WIDTH, 15, 12];
const FUTURE_DESCRIPTION_WIDTH = 32;
const FUTURE_COL_WIDTHS = [12, FUTURE_DESCRIPTION_WIDTH, 15, 15, 12];

async function invoiceAction(options: { account: string; month?: string; json?: boolean; summary?: boolean }): Promise<void> {
  // Before any API call: 2026-13 used to reach the API (400) and 2026-00 to
  // show December's invoice (real use 2026-10-19).
  if (options.month) parseInvoiceMonth(options.month);

  const account = await resolveCardOrExit(options.account);

  // The due day is the card's anchor (cardDueAnchor), same as entries list
  // and entries create use.
  const anchor = await cardDueAnchor(account);
  const dueDate = options.month ? dueDateInMonth(options.month, anchor) : anchor;

  const invoice = await fetchInvoiceToShow(account.id, dueDate);
  if (!invoice.items) exitWithError(t('errorInvoiceNoLancamentos', account.id, dueDate));
  const entries = normalizeCardEntries(invoice.items, invoice.dueDate);
  const summary = normalizeInvoiceSummary(invoice, account);

  // --json alone stays the bare array of items (option B, 2026-10-19);
  // --summary adds the bill: { invoice, entries }.
  if (options.json) {
    console.log(JSON.stringify(options.summary ? { invoice: summary, entries } : entries, null, 2));
    return;
  }

  const symbol = await loadCurrencySymbol(account.moeda);
  const table = newTable({
    head: [t('labelPurchase'), t('labelDescription'), t('labelValue'), t('labelCategory')],
    style: { head: ['cyan'] },
    colWidths: INVOICE_COL_WIDTHS,
  });

  for (const entry of entries) {
    table.push([
      // The web's invoice lists items by purchase date; date in --json is the due date.
      entry.purchaseDate,
      truncate(entry.description, INVOICE_DESCRIPTION_WIDTH),
      formatCurrency(entry.value, symbol),
      cell(entry.categoryId),
    ]);
  }

  // Summing the items double-counts when a payment (tipo p) is listed: use the
  // API's bill total instead (real use 2026-10-19).
  const total = whenKnown(summary.total ?? invoice.bill.valor, (value) => formatCurrency(value, symbol));
  logger.header(t('cardsInvoiceHeader', account.nome, dueDate, entries.length, total));
  printInvoiceSummary(invoiceSummaryRows(summary, symbol));
  // --summary without --json: the summary only, no items table.
  if (options.summary) return;
  console.log(table.toString());
}

const invoiceCommand = cardsCommand
  .command('invoice')
  .description(t('cardsInvoiceDescription'))
  .requiredOption('-a, --account <id>', t('cardsAccountOption'))
  .option('--month <YYYY-MM>', t('cardsInvoiceMonthOption'))
  .option('--json', t('cardsInvoiceJsonOption'))
  .option('--summary', t('cardsInvoiceSummaryOption'))
  .action(action(invoiceAction));

// -a, --month and --json belong to `invoice`, which parses them wherever they
// appear; the subcommands read them through optsWithGlobals().
invoiceCommand
  .command('close')
  .description(t('cardsInvoiceCloseDescription'))
  .option('--from <account>', t('cardsInvoiceCloseFromOption'))
  .option('--date <YYYY-MM-DD>', t('cardsInvoiceCloseDateOption'))
  .option('--no-payment', t('cardsInvoiceCloseNoPaymentOption'))
  .option('--dry-run', t('cardsInvoiceDryRunOption'))
  .option('--dangerously-skip-confirmation', t('cardsInvoiceSkipConfirmationOption'))
  .action(action(closeInvoiceAction));

invoiceCommand
  .command('reopen')
  .description(t('cardsInvoiceReopenDescription'))
  .option('--dry-run', t('cardsInvoiceDryRunOption'))
  .option('--dangerously-skip-confirmation', t('cardsInvoiceSkipConfirmationOption'))
  .action(action(reopenInvoiceAction));

async function futureAction(options: { account: string; json?: boolean }): Promise<void> {
  const account = await resolveCardOrExit(options.account);

  const installments = normalizeCardInstallments(await fetchCardFuture(account.id));

  if (options.json) {
    console.log(JSON.stringify(installments, null, 2));
    return;
  }

  const symbol = await loadCurrencySymbol(account.moeda);
  const table = newTable({
    head: [t('labelDate'), t('labelDescription'), t('labelValue'), t('labelInstallment'), t('labelRemaining')],
    style: { head: ['cyan'] },
    colWidths: FUTURE_COL_WIDTHS,
  });

  for (const item of installments) {
    table.push([
      cell(item.date),
      cell(item.description, (description) => truncate(description, FUTURE_DESCRIPTION_WIDTH)),
      formatCurrency(item.value, symbol),
      cell(item.installment),
      cell(item.remaining),
    ]);
  }

  const total = installments.reduce((sum, i) => sum + i.value, 0);
  logger.header(t('cardsFutureHeader', account.nome, installments.length, formatCurrency(total, symbol)));
  console.log(table.toString());
}

cardsCommand
  .command('future')
  .description(t('cardsFutureDescription'))
  .requiredOption('-a, --account <id>', t('cardsAccountOption'))
  .option('--json', t('jsonOption'))
  .action(action(futureAction));
