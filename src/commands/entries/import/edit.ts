import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { t } from '../../../lib/i18n/index.js';
import { runInheritedShell } from '../../../lib/child-process.js';
import type { ReadCategory } from '../../../lib/api/registry-contract.js';
import type { CategoryCatalog } from '../category.js';
import type { ExistingEntry, ImportCandidate } from './candidates.js';
import type { ImportDocument, BankTransactionRow, ImportPlanItem } from './document.js';
import { parseEditFile, renderEditFile, withErrors } from './edit-file.js';
import { PlanError, type RunDocument } from './run-document.js';
import { resolveSelection } from './resolved-selection.js';
import { planSelection } from './selection.js';
import type { ImportRequirements } from './plan.js';

/** The edited run and the categories it imports with. */
export interface EditedRun {
  run: RunDocument;
  categories: ReadCategory[];
}

interface EditOptions {
  today: string;
  required: ImportRequirements;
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
  // A line with a refused identifier is left out of the plan: its problem is already reported.
  const selection = await resolveSelection(items, document.account.id, options.catalog);
  try {
    const run = planSelection(document, selection, {
      today: options.today,
      required: options.required,
      dryRun: options.dryRun,
      source: '--edit',
      entryHint: (prefix) => t('importEntryHintEdit', prefix),
      linkable: options.linkable,
      notesSetting: options.notesSetting,
      existing: options.existing,
    });
    return { run, categories: selection.categories };
  } catch (error) {
    if (error instanceof PlanError) return { errors: [...error.problems] };
    throw error;
  }
}
