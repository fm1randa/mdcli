import { fetchAccountById, fetchBankTransactions, fetchImportCandidates, fetchImportDuplicates, isCreditCard } from '../../../lib/api.js';
import type { Account } from '../../../types/index.js';
import { exitWithError } from '../../../utils/action.js';
import { t } from '../../../lib/i18n/index.js';
import { ownDueDate } from '../card-invoice.js';
import { formatCurrency } from '../../../utils/currency.js';
import { logger } from '../../../utils/logger.js';
import { cell, listCell } from '../../../utils/text.js';
import { categoryCatalog, type CategoryCatalog } from '../category.js';
import { fillAiCategories } from './ai.js';
import { fillTransferCategories } from './transfer.js';
import { invoiceItems } from './card-invoices.js';
import { automaticLinks, candidatesFor, readExisting, type ExistingEntry, type ImportCandidate } from './candidates.js';
import { toImportDocument, type ImportDocument, type BankTransactionRow, type SuggestedCategory } from './document.js';
import { aiRequest, duplicateId, loadedDateBounds } from './suggest.js';
import { aiEnabled, parseAutoLink, readImportPreferences, resolveImportPreferences, settingNotes, type ImportPreferenceFlags, type ImportPreferences } from './preferences.js';
import { resolveAccountOrExit } from '../../account-id.js';
import { accountConnection } from '../../connection.js';
import { warnConnectionHealth } from '../../connection-health.js';
import { asRecord, nonEmptyTextOrNull } from '../../../lib/payload.js';
import { calendarDateFlag, defaultSince, earliestSince, explicitSince } from './since.js';
import { today } from '../../../lib/dates.js';
import { newTable } from '../../../utils/table.js';

export interface ImportLoadOptions {
  account: string;
  since?: string;
  searchFrom?: string;
  searchTo?: string;
}

/** The flags that override the saved import settings for one run (`ImportPreferenceFlags`). */
export interface ImportSettingOptions {
  autoLink?: string;
  rules?: boolean;
  ai?: boolean;
}

interface ImportListOptions extends ImportLoadOptions, ImportSettingOptions {
  json?: boolean;
}

export async function listAction(options: ImportListOptions): Promise<void> {
  const loaded = await loadImport(options, { autoLink: parseAutoLink(options.autoLink), rules: options.rules, ai: options.ai });
  const { document } = loaded;
  await fillSuggestions(loaded);
  if (options.json) {
    console.log(JSON.stringify(document, null, 2));
    return;
  }
  printStatement(document);
  for (const note of settingNotes(loaded.preferences)) logger.info(note);
}

export interface LoadedImport {
  document: ImportDocument;
  account: Account | undefined;
  /** The raw statement payload, row for row with `document.transactions`. */
  payload: unknown;
  /** Row for row, every Entry a plan may link: the candidates plus the Reconciled ones they hide. */
  linkable: ImportCandidate[][];
  /** Every Entry the run may link, by id, with the fields `sobrescrever` replaces. */
  existing: ReadonlyMap<number, ExistingEntry>;
  /** The Connection's `markImportedWindowDays`: the commit marks back this many days from the page's latest. */
  markImportedWindowDays: number | null;
  /** The import settings this load followed: the AI step and the commit read them too. */
  preferences: ImportPreferences;
}

/**
 * The statement with rule suggestions, duplicates, and candidates. Reads only (GET).
 * The AI suggestion is a separate step (`fillSuggestions`): `import run --ids` takes its category from --category.
 */
export async function loadImport(options: ImportLoadOptions, flags: ImportPreferenceFlags): Promise<LoadedImport> {
  const searchFrom = calendarDateFlag(options.searchFrom);
  const searchTo = calendarDateFlag(options.searchTo);

  const day = today();
  const requested = explicitSince(options.since, day);
  const accountId = await resolveAccountOrExit(options.account);
  const link = await accountConnection(accountId);
  const { connectionAccount } = link;
  if (connectionAccount === null) {
    exitWithError(t('errorConnectionMissingAccountId', accountId, link.connectionId));
  }
  warnConnectionHealth(link.connectionId, link.health);
  const account = await fetchAccountById(accountId);
  const card = account !== undefined && isCreditCard(account);
  if (card && (searchFrom !== undefined || searchTo !== undefined)) {
    exitWithError(t('errorCardSearchWindow'));
  }
  // Like the web: the import badge shows the connection's summary (what the server has not seen imported),
  // but a GET rarely has one (the web gets it from the sync PUT, which the CLI never sends on its own).
  // Without it, load what the web's import button loads: everything since a date, already imported or not.
  const summary = requested === undefined ? summaryStatement(link.summary) : null;
  const since = summary === null ? (requested ?? defaultSince(account?.dataUltimoExtrato, day)) : null;
  const payload: unknown = since === null ? summary : await fetchBankTransactions(connectionAccount, since);
  const preferences = resolveImportPreferences(await readImportPreferences(), flags);
  const document = toImportDocument({
    accountId,
    accountName: account?.nome ?? null,
    connectionId: link.connectionId,
    connectionAccount,
    source: since === null ? 'summary' : 'statement',
    since,
    payload,
    rules: preferences.rules.value,
  });
  // A card searches its whole invoice, not a window: `search` must not announce one.
  if (card) document.search = { from: null, to: null };
  if (searchFrom !== undefined) document.search.from = searchFrom;
  if (searchTo !== undefined) document.search.to = searchTo;
  // One flag alone can cross the default end the statement sets, so the window is checked once, here.
  const from = document.search.from;
  const to = document.search.to;
  if (from !== null && to !== null && from > to) {
    exitWithError(t('errorSearchStartAfterEnd', from, to));
  }
  await fillDuplicates(document, accountId);
  const { linkable, existing } = await fillCandidates(document, account, payload, preferences);
  return { document, account, payload, linkable, existing, markImportedWindowDays: link.markImportedWindowDays, preferences };
}

/** `LoadedImport.linkable` looked up by row, for `planSelection`. */
export function linkableOf(loaded: LoadedImport): (row: BankTransactionRow) => readonly ImportCandidate[] {
  return (row) => loaded.linkable[loaded.document.transactions.indexOf(row)] ?? [];
}

/** The AI category for the rows the rules left without one, and every suggested category's name. */
export async function fillSuggestions(
  loaded: LoadedImport,
  catalog: CategoryCatalog = categoryCatalog(),
): Promise<void> {
  const { document, payload } = loaded;
  if (aiEnabled(loaded.preferences)) await fillAiCategories(document, statementRows(payload).map(aiRequest), catalog);
  else document.ai = 'disabled';
  await fillTransferCategories(document, catalog);
  await fillCategoryNames(document, catalog);
}

/** `nome` from the Category catalog. An id the catalog does not have stays null. */
async function fillCategoryNames(document: ImportDocument, catalog: CategoryCatalog): Promise<void> {
  const pending: SuggestedCategory[] = [];
  for (const row of document.transactions) {
    if (row.suggestedCategory !== null) pending.push(row.suggestedCategory);
  }
  if (pending.length === 0) return;
  const items = await catalog();
  const names = new Map<number, string>();
  for (const item of items) names.set(item.id, item.nome);
  for (const category of pending) {
    category.name = names.get(category.id) ?? null;
  }
}

/** Same date and same value as an existing Entry. A duplicate is skipped, and the id stays visible. */
async function fillDuplicates(document: ImportDocument, accountId: number): Promise<void> {
  const bounds = loadedDateBounds(document.transactions.map((row) => row.date));
  if (bounds === null) return;
  const payload: unknown = await fetchImportDuplicates(accountId, bounds.start, bounds.end);
  for (const row of document.transactions) {
    const id = duplicateId(row.date, row.value, payload);
    row.duplicateOf = id;
    if (id !== null) row.action = 'skip';
  }
}

/**
 * Same value inside the search window (a card: anywhere in its invoice), and the one Entry the web
 * links on its own (`entry`). A linked row conciliates, and that wins over a duplicate. Reconciled Entries stay out of
 * `candidates` unless linked, but a plan or the editor may still link one (`linkable`).
 */
async function fillCandidates(
  document: ImportDocument,
  account: Account | undefined,
  payload: unknown,
  preferences: ImportPreferences,
): Promise<Pick<LoadedImport, 'linkable' | 'existing'>> {
  const linkable = document.transactions.map((): ImportCandidate[] => []);
  if (document.transactions.length === 0) return { linkable, existing: new Map() };
  const card = account !== undefined && isCreditCard(account);
  const rows = card ? await invoiceRows(account, document) : await windowRows(document);
  const { from, to } = document.search;
  const existing = readExisting(rows, card ? 'invoice' : 'entry').filter(
    (item) => card || (from !== null && to !== null && item.candidate.date >= from && item.candidate.date <= to),
  );
  const docs = documentNumbers(payload);
  const banks = document.transactions.map((row, index) => ({
    date: row.date,
    value: row.value,
    ndocumento: docs[index] ?? null,
    integrationId: row.integrationId,
  }));
  const linked = automaticLinks(banks, existing, preferences.autoLink.value);
  document.transactions.forEach((bankTransaction, index) => {
    const id = linked[index] ?? null;
    const matched = candidatesFor(banks[index], existing, card);
    bankTransaction.candidates = matched
      .filter((item) => !item.reconciled || item.candidate.id === id)
      .map((item) => item.candidate);
    linkable[index] = matched.map((item) => item.candidate);
    bankTransaction.entry = id;
    bankTransaction.alreadyConciliated = id !== null && matched.some((item) => item.candidate.id === id && item.reconciled);
    if (id !== null) bankTransaction.action = 'conciliate';
  });
  return { linkable, existing: new Map(existing.map((item) => [item.candidate.id, item])) };
}

/** A checking account searches the statement period ±2 days; no period means nothing to search. */
async function windowRows(document: ImportDocument): Promise<unknown[]> {
  const { from, to } = document.search;
  if (from === null || to === null) return [];
  return fetchImportCandidates(document.account.id, from, to);
}

/**
 * A card's candidates are its whole `proximoVencimento` invoice, like the web, plus the earlier
 * invoices the purchases fall in (issue #281): no date window.
 */
async function invoiceRows(account: Account, document: ImportDocument): Promise<unknown[]> {
  const due = ownDueDate(account);
  if (due === null) {
    // No primeiraFatura fallback, like the web (see ownDueDate).
    exitWithError(t('errorCardNoDueDate', account.id));
  }
  return invoiceItems(account.id, due, document.transactions.map((row) => row.date));
}

/** `{inicio, fim, saldo, lancamentos}` from the connection, or null without a Bank Transaction in it (the web shows no badge). */
function summaryStatement(summary: unknown): Record<string, unknown> | null {
  const record = asRecord(summary);
  const rows = record?.lancamentos;
  return Array.isArray(rows) && rows.length > 0 ? record : null;
}

/** Why there is nothing to list or import, and how to load more. */
export function nothingNewMessage(document: ImportDocument): string {
  const none = t('importNothingNew', document.since ?? '-');
  const floor = earliestSince();
  if (document.since !== null && document.since <= floor) return none;
  return `${none}${t('importNothingNewHint', floor)}`;
}

export function statementRows(payload: unknown): unknown[] {
  const rows = asRecord(payload)?.lancamentos;
  return Array.isArray(rows) ? rows : [];
}

function documentNumbers(payload: unknown): (string | null)[] {
  return statementRows(payload).map((row) => nonEmptyTextOrNull(asRecord(row)?.ndocumento));
}

function printStatement(document: ImportDocument): void {
  if (document.transactions.length === 0) {
    logger.info(nothingNewMessage(document));
    return;
  }

  const table = newTable({
    head: [
      t('labelPrefix'),
      t('labelDate'),
      t('labelValue'),
      t('labelDescription'),
      t('labelCategory'),
      t('labelSuggestedDescription'),
      t('labelTags'),
      t('labelDuplicate'),
      t('labelCandidates'),
      t('labelAction'),
    ],
    style: { head: ['cyan'] },
  });
  for (const bankTransaction of document.transactions) {
    table.push([
      cell(bankTransaction.id),
      cell(bankTransaction.date),
      cell(bankTransaction.value, formatCurrency),
      cell(bankTransaction.bankDescription),
      cell(categoryLabel(bankTransaction.suggestedCategory, bankTransaction.transferAccount)),
      cell(bankTransaction.suggestedDescription),
      listCell(bankTransaction.suggestedTagIds),
      cell(bankTransaction.duplicateOf),
      listCell(bankTransaction.candidates, (item) => {
        if (item.id !== bankTransaction.entry) return String(item.id);
        return bankTransaction.alreadyConciliated
          ? t('importCandidateAlreadyConciliated', item.id)
          : t('importCandidateLinked', item.id);
      }),
      actionLabel(bankTransaction),
    ]);
  }
  const { start, end } = document.statement;
  logger.header(
    document.source === 'summary'
      ? t('importListSummaryHeader', document.transactions.length, start ?? '-', end ?? '-')
      : t('importListStatementHeader', document.transactions.length, document.since ?? '-'),
  );
  console.log(table.toString());
  if (document.ai === 'unavailable') {
    logger.warning(t('warningAiUnavailable'));
  }
}

/** The default action; `import` without a category is the old `needs-category` state. */
function actionLabel(row: BankTransactionRow): string {
  return row.action === 'import' && row.category === null ? 'needs-category' : row.action;
}

/** The suggested category, then ` -> <account>` on a transfer, as the --edit line writes it. */
function categoryLabel(category: SuggestedCategory | null, transferAccount: string | null): string | null {
  if (category === null) return null;
  const label = category.name ?? String(category.id);
  const named = category.source === 'ai' ? `${label} (AI)` : label;
  return transferAccount === null ? named : `${named} -> ${transferAccount}`;
}
