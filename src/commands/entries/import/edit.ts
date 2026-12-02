import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { t } from '../../../lib/i18n/index.js';
import { runInheritedShell } from '../../../lib/sync-child.js';
import type { Category } from '../../../types/index.js';
import type { CategoryCatalog } from '../category.js';
import type { ExistingEntry, ImportCandidate } from './candidates.js';
import type { ImportDocument, BankTransactionRow, ImportPlanItem } from './document.js';
import { parseEditFile, renderEditFile, withErrors } from './edit-file.js';
import { PlanError, type RunDocument } from './run-document.js';
import { planSelection, selectionCategories } from './selection.js';
import { selectionTags } from './tags.js';
import { selectionTransferAccounts } from './transfer.js';

/** The edited run and the categories it imports with. */
export interface EditedRun {
  run: RunDocument;
  categories: Category[];
}

interface EditOptions {
  today: string;
  dryRun: boolean;
  linkable: (row: BankTransactionRow) => readonly ImportCandidate[];
  /** The Category catalog, read once for the file and every round of checks. */
  catalog: CategoryCatalog;
  /** "Salvar descrição original como Observações" for this run: notes on `conciliate` need it. */
  notesSetting: boolean;
  /** Every Entry of the search window, for a `conciliate` that names several. */
  existing: ReadonlyMap<number, ExistingEntry>;
}

/**
 * The --edit loop, like `git rebase -i`: write the file, run $EDITOR, read it back, validate.
 * An invalid file goes back to the editor with `# error:` lines on top; returned unchanged,
 * it aborts. No command line returns null (cancel). The file is removed however this ends.
 */
export async function editRun(
  document: ImportDocument,
  options: EditOptions,
): Promise<EditedRun | null> {
  const editor = process.env.EDITOR?.trim() ?? '';
  if (editor === '') throw new Error(t('errorEditorRequired'));
  const dir = mkdtempSync(join(tmpdir(), 'mdcli-import-'));
  const file = join(dir, 'import.txt');
  try {
    let text = renderEditFile(document, await options.catalog());
    let shownErrors: string[] = [];
    for (;;) {
      writeFileSync(file, text, { mode: 0o600 });
      openEditor(editor, file);
      const edited = readFileSync(file, 'utf-8');
      if (shownErrors.length > 0 && edited === text) {
        throw new Error(t('errorEditUnchangedInvalid', shownErrors.join('\n')));
      }
      const { items, errors } = parseEditFile(edited, document.transactions);
      if (items.length === 0 && errors.length === 0) return null;
      const outcome = await planItems(document, items, options);
      if ('run' in outcome && errors.length === 0) return outcome;
      shownErrors = [...errors, ...('errors' in outcome ? outcome.errors : [])];
      text = withErrors(edited, shownErrors);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function openEditor(editor: string, file: string): void {
  // $EDITOR may contain arguments (`code --wait`), so the command is one shell string.
  const result = runInheritedShell(`${editor} "${file}"`);
  if (result.error !== undefined) {
    throw new Error(t('errorCouldNotRunEditor', editor, result.error.message));
  }
  if (result.status !== 0) {
    const how = result.status === null
      ? t('editorStoppedBySignal', result.signal ?? 'a signal')
      : t('editorExitedWithCode', result.status);
    throw new Error(t('errorEditorStopped', editor, how));
  }
}

/**
 * The same category check and the same plan as `--plan`. Every problem is collected, so one round shows them all.
 */
async function planItems(
  document: ImportDocument,
  items: readonly ImportPlanItem[],
  options: EditOptions,
): Promise<EditedRun | { errors: string[] }> {
  const { categories, problems: categoryProblems } = await selectionCategories(items, options.catalog);
  const { transferAccounts, problems: accountProblems } = await selectionTransferAccounts(items, document.account.id);
  const { tags, problems: tagProblems } = await selectionTags(items);
  const problems = [...categoryProblems, ...accountProblems, ...tagProblems];
  // A refused category or Account is already reported; planning that line again would only add a second problem.
  const usable = items.filter((item) => (item.category === null || categories.has(item.category))
    && (item.transferAccount === null || transferAccounts.has(item.transferAccount)));
  try {
    const run = planSelection(document, usable, {
      categories,
      transferAccounts,
      today: options.today,
      dryRun: options.dryRun,
      source: '--edit',
      entryHint: (prefix) => t('importEntryHintEdit', prefix),
      linkable: options.linkable,
      notesSetting: options.notesSetting,
      tags,
      existing: options.existing,
    });
    return problems.length > 0 ? { errors: problems } : { run, categories: [...categories.values()] };
  } catch (error) {
    if (error instanceof PlanError) return { errors: [...problems, ...error.problems] };
    throw error;
  }
}
