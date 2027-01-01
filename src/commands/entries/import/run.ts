import { isCreditCard } from '../../../lib/api.js';
import { settingOn } from '../../../lib/usage-settings.js';
import { resolveReferenceOrThrow } from '../../../lib/reference.js';
import { today } from '../../../lib/dates.js';
import type { ReadCategory } from '../../../lib/api/registry-contract.js';
import { exitAfterFlush, exitWithError } from '../../../utils/action.js';
import { t } from '../../../lib/i18n/index.js';
import { logger } from '../../../utils/logger.js';
import { promptConfirmation } from '../../../utils/prompt.js';
import { categoryCatalog } from '../category.js';
import { commitRun } from './commit.js';
import { applyOverwrite, readOverwrite, resolveOverwrite } from './overwrite.js';
import { editRun } from './edit.js';
import { fillSuggestions, linkableOf, loadImport, statementRows, type ImportLoadOptions, type ImportSettingOptions, type LoadedImport } from './list.js';
import { nothingNewMessage, warnUnreconciledGroups } from './list-output.js';
import { parseAutoLink, reportedSettings, type ImportPreferenceFlags } from './preferences.js';
import type { ImportDocument } from './document.js';
import { planRun, type ImportRequirements } from './plan.js';
import { pickBankTransactions, unmatchedPrefix } from './prefix.js';
import { emptyRun, failOnProblems, runJson, type RunDocument } from './run-document.js';
import { readPlanFile } from './plan-file.js';
import { overwrittenNames, printRun, warnValueChanges } from './run-output.js';
import { loadAccountSymbol } from '../../../lib/currencies.js';
import { resolveSelection } from './resolved-selection.js';
import { importCategory, planSelection } from './selection.js';

interface ImportRunOptions extends ImportLoadOptions, ImportSettingOptions {
  ids?: string;
  category?: string;
  reject?: string;
  plan?: string;
  edit?: boolean;
  includeDuplicates?: boolean;
  overwrite?: boolean;
  fillDescription?: boolean;
  notesFromDescription?: boolean;
  dryRun?: boolean;
  yes?: boolean;
  json?: boolean;
}

export async function runAction(options: ImportRunOptions): Promise<void> {
  if (options.json && !options.yes && !options.dryRun) {
    exitWithError(t('errorImportJsonRequires'));
  }
  const dryRun = options.dryRun === true;
  const flags: ImportPreferenceFlags = {
    autoLink: parseAutoLink(options.autoLink),
    rules: options.rules,
    ai: options.ai,
    notesFromDescription: options.notesFromDescription,
  };
  const planned = await plannedRun(options, today(), flags);
  if (planned === null) {
    if (!options.json) logger.info(t('importNothingToDo'));
    return;
  }
  const { run: pending, loaded, categories } = planned;
  pending.settings = reportedSettings(loaded.preferences);
  const { document, account, payload } = loaded;
  if (document.transactions.length === 0) {
    if (options.json) console.log(JSON.stringify(runJson(pending), null, 2));
    else logger.info(t('importNothingNewWritten', nothingNewMessage(document)));
    return;
  }

  const overwrite = resolveOverwrite(await readOverwrite(), {
    overwrite: options.overwrite,
    fillDescription: options.fillDescription,
  });
  const run = applyOverwrite(pending, overwrite, { document, statementRows: statementRows(payload), existing: loaded.existing });
  const context = {
    accountName: document.account.name,
    categories,
    names: options.json ? null : await overwrittenNames(run),
  };
  // The web's commit marks every row of the statement it read, so a run that only leaves rows
  // alone (skip) still commits: markImported is how the web persists "Não importar".
  const symbol = await loadAccountSymbol(document.account.id, account && [account]);
  if (!options.json) printRun(run, { ...context, symbol });
  warnValueChanges(run, symbol);
  warnUnreconciledGroups(run.imported.map(({ prefix, unreconciledGroups }) => ({ id: prefix, unreconciledGroups })));
  if (!dryRun) {
    if (!options.yes && !options.json) {
      const confirmed = await promptConfirmation(t('confirmImport'));
      if (!confirmed) {
        logger.info(t('importCancelled'));
        await exitAfterFlush(0);
      }
    }
    await commitRun({
      run,
      document,
      statementRows: statementRows(payload),
      creditCard: account !== undefined && isCreditCard(account),
      markImportedWindowDays: loaded.markImportedWindowDays,
      notesField: settingOn(loaded.preferences.usage, 'observacoes'),
    });
    if (!options.json) logger.success(t('importWritten', String(context.accountName ?? run.accountId)));
  }
  if (options.json) console.log(JSON.stringify(runJson(run), null, 2));
}

interface PlannedRun {
  run: RunDocument;
  loaded: LoadedImport;
  /** Every category the run imports with, for the summary table. */
  categories: ReadCategory[];
}

/** The run from one of the three ways to select: flags, --plan, or --edit. Null when --edit is cancelled. */
async function plannedRun(options: ImportRunOptions, today: string, flags: ImportPreferenceFlags): Promise<PlannedRun | null> {
  if (options.plan !== undefined && options.edit) exitWithError(t('errorPlanDoesNotCombineWithEdit'));
  const source = options.plan !== undefined ? '--plan' : options.edit ? '--edit' : null;
  if (source === null) return fromFlags(options, today, flags);
  // --include-duplicates is a common flag: with --edit it opens duplicates as import; in a --plan file each action rules.
  const conflicting = (['ids', 'category', 'reject'] as const).find(
    (key) => options[key] !== undefined,
  );
  if (conflicting !== undefined) {
    exitWithError(t('errorFlagDoesNotCombine', FLAG_NAMES[conflicting], source));
  }
  return options.plan === undefined ? fromEdit(options, today, flags) : fromPlan(options, options.plan, today, flags);
}

/** --ids with --category, and --reject. */
async function fromFlags(options: ImportRunOptions, today: string, flags: ImportPreferenceFlags): Promise<PlannedRun> {
  if (options.category !== undefined && options.ids === undefined) {
    exitWithError(t('errorCategoryOnlyIds'));
  }
  if (options.ids !== undefined && options.category === undefined) {
    exitWithError(t('errorIdsNeedsCategory'));
  }
  if (options.ids === undefined && options.reject === undefined) {
    exitWithError(t('errorNothingSelected', listCommand(options)));
  }
  const ids = prefixList(options.ids, '--ids');
  const rejects = prefixList(options.reject, '--reject');
  const repeated = ids.find((id) => rejects.some((other) => other.toLowerCase() === id.toLowerCase()));
  if (repeated !== undefined) {
    exitWithError(t('errorPrefixInBoth', repeated));
  }

  const category = options.category === undefined ? null : await importCategory(options.category);
  const loaded = await loadImport(options, flags);
  const { transactions: bankTransactions } = loaded.document;
  const problems: string[] = [];
  const picked = pickBankTransactions(bankTransactions, ids, '--ids', problems);
  const rejected = pickBankTransactions(bankTransactions, rejects, '--reject', problems);
  failOnProblems(withNothingNew(problems, loaded.document));
  const both = picked.find((row) => rejected.includes(row));
  if (both !== undefined) {
    exitWithError(t('errorSelectedByBoth', String(both.id ?? both.integrationId)));
  }
  const run = planRun(loaded.document, {
    toImport: picked,
    rejects: rejected,
    category,
    includeDuplicates: options.includeDuplicates === true,
    today,
    dryRun: options.dryRun === true,
    required: importRequirements(loaded),
  });
  return { run, loaded, categories: category === null ? [] : [category] };
}

/** --plan <file>: each item says its own action. The file is checked before any request. */
async function fromPlan(options: ImportRunOptions, path: string, today: string, flags: ImportPreferenceFlags): Promise<PlannedRun> {
  const { accountId: planAccountId, since: planSince, search: planSearch, transactions: items } = readPlanFile(path);
  const accountId = (await resolveReferenceOrThrow('accounts', options.account, 'read')).id;
  if (planAccountId !== null && planAccountId !== accountId) {
    exitWithError(t('errorPlanAccountMismatch', String(planAccountId), String(accountId)));
  }
  const selection = await resolveSelection(items, accountId);
  failOnProblems(selection.problems);
  // Like --since, --search-from and --search-to each override their own side of the plan's window.
  const loaded = await loadImport({
    ...options,
    since: options.since ?? planSince ?? undefined,
    planSearch,
  }, flags);
  if (loaded.document.transactions.length === 0) {
    failOnProblems(withNothingNew(items.map((item) => unmatchedPrefix(item.id ?? '', '--plan')), loaded.document));
  }
  const run = planSelection(loaded.document, selection, {
    today,
    required: importRequirements(loaded),
    dryRun: options.dryRun === true,
    source: '--plan',
    entryHint: () => t('importEntryHintPlan'),
    linkable: linkableOf(loaded),
    notesSetting: loaded.preferences.notes.value,
    existing: loaded.existing,
  });
  return { run, loaded, categories: selection.categories };
}

/** --edit: the same selection as --plan, written in $EDITOR over the statement with its suggestions. */
async function fromEdit(options: ImportRunOptions, today: string, flags: ImportPreferenceFlags): Promise<PlannedRun | null> {
  const loaded = await loadImport(options, flags);
  if (loaded.document.transactions.length === 0) return nothingNew(loaded, options);
  const catalog = categoryCatalog();
  await fillSuggestions(loaded, catalog);
  if (options.includeDuplicates) includeDuplicates(loaded.document);
  const edited = await editRun(loaded.document, {
    today,
    required: importRequirements(loaded),
    dryRun: options.dryRun === true,
    linkable: linkableOf(loaded),
    catalog,
    notesSetting: loaded.preferences.notes.value,
    existing: loaded.existing,
  });
  return edited === null ? null : { ...edited, loaded };
}

/** The required-fields rule of the plan: the loaded usage settings, on the imported account. */
function importRequirements(loaded: LoadedImport): ImportRequirements {
  return { settings: loaded.preferences.usage, isCard: loaded.account !== undefined && isCreditCard(loaded.account) };
}

/** No Bank Transaction to choose from: an empty run, so nothing is selected, prompted, or written. */
function nothingNew(loaded: LoadedImport, options: ImportRunOptions): PlannedRun {
  return { run: emptyRun(loaded.document, options.dryRun === true), loaded, categories: [] };
}

/** Prefixes that match nothing in an empty statement: say why it is empty and how to load the plan's transactions. */
function withNothingNew(problems: string[], document: ImportDocument): string[] {
  return problems.length > 0 && document.transactions.length === 0
    ? [...problems, t('importRunNothingNew', document.since ?? '-')]
    : problems;
}

/** `entries import list` for the same account and statement, as the user would type it. */
function listCommand(options: ImportRunOptions): string {
  const args = ['mdcli', 'entries', 'import', 'list', '-a', options.account];
  if (options.since !== undefined) args.push('--since', options.since);
  return args.map((arg) => (/^[\w./:@-]+$/.test(arg) ? arg : JSON.stringify(arg))).join(' ');
}

/** A duplicate the listing would skip opens as import (or without a category) instead. A linked one stays linked, and one a group records stays skipped. */
function includeDuplicates(document: ImportDocument): void {
  for (const row of document.transactions) {
    if (row.duplicateOf === null || row.action !== 'skip') continue;
    if (row.conciliatedGroup !== undefined) continue;
    row.action = 'import';
  }
}

const FLAG_NAMES = {
  ids: '--ids',
  category: '--category',
  reject: '--reject',
} as const;

/** Comma-separated prefixes. An empty list is a typo, not an empty selection. */
function prefixList(input: string | undefined, flag: string): string[] {
  if (input === undefined) return [];
  const prefixes = input.split(',').map((part) => part.trim()).filter((part) => part !== '');
  if (prefixes.length === 0) {
    exitWithError(t('errorPrefixNeedsOne', flag));
  }
  return prefixes;
}
