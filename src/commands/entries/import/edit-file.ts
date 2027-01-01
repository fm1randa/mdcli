import { recordsNamed, sameName } from '../../../lib/reference.js';
import { t } from '../../../lib/i18n/index.js';
import type { ReadCategory } from '../../../lib/api/registry-contract.js';
import { parseAmount } from '../../../utils/parse.js';
import {
  SELECTION_ACTIONS,
  entryGroup,
  type ImportDocument,
  type ImportPlanItem,
  type BankTransactionRow,
} from './document.js';
import { matchPrefix } from './prefix.js';
import { readEntryId } from './selection.js';

const ERROR_MARK = '# error: ';
/** Between the category and the other Account of a transfer: `<category> -> <account>`. */
const TRANSFER_MARK = ' -> ';
/** Start a line under a command line that writes that row's notes (`observacoes`) or tags. */
const NOTES_MARK = 'notes:';
const TAGS_MARK = 'tags:';

/**
 * The --edit file: one command line per Bank Transaction, candidates as comments above it, help below.
 * `categories` is the catalog: a suggested category whose name another category shares is written by id.
 */
export function renderEditFile(document: ImportDocument, categories: readonly ReadCategory[]): string {
  const out: string[] = [];
  const unusable: string[] = [];
  for (const row of document.transactions) {
    if (row.id === null || row.date === null || row.value === null) {
      unusable.push(row.id ?? row.integrationId ?? '?');
      continue;
    }
    if (row.conciliatedGroup !== undefined) out.push(t('importEditConciliatedGroup', row.id, row.conciliatedGroup));
    if (row.candidates.length > 0) {
      out.push(t('importEditCandidates', row.id));
      for (const candidate of row.candidates) {
        const description = candidate.description === null ? '' : ` ${candidate.description}`;
        out.push(`# ${candidate.id} ${candidate.date} ${amount(candidate.value)}${description}`);
      }
    }
    const category = suggestedCategoryText(row, categories);
    const transfer = row.transferAccount === null ? '' : `${TRANSFER_MARK}${row.transferAccount}`;
    const description = row.description ?? '';
    out.push(`${defaultCommand(row)} ${row.date} ${amount(row.value)} ${category}${transfer} | ${description}`);
  }
  if (unusable.length > 0) out.push('', t('importEditLeftOut', unusable.join(', ')));
  const name = document.account.name ?? String(document.account.id);
  out.push(
    '',
    t('importEditImportFor', name, document.statement.start ?? '-', document.statement.end ?? '-'),
    t('importEditCommandsHeader'),
    t('importEditImportCommand'),
    t('importEditTransferCommand'),
    t('importEditConciliateCommand'),
    t('importEditReconciledNote'),
    t('importEditNotesCommand'),
    t('importEditTagsCommand'),
    t('importEditSkipCommand'),
    t('importEditRejectCommand'),
    t('importEditDateValueNote'),
    t('importEditCommentsNote'),
  );
  return `${out.join('\n')}\n`;
}

/** The suggested category's name, or its id when there is no name or the name is not unique. */
function suggestedCategoryText(row: BankTransactionRow, categories: readonly ReadCategory[]): string {
  const suggested = row.suggestedCategory;
  if (suggested === null) return '';
  const name = suggested.name;
  if (name === null) return String(suggested.id);
  return recordsNamed(categories, name).length > 1 ? String(suggested.id) : name;
}

/** The command, the id and, on conciliate, the automatically linked Entry. */
function defaultCommand(row: BankTransactionRow): string {
  const id = row.id ?? '';
  if (row.action === 'conciliate' && row.entry !== null) return `conciliate ${id} ${row.entry}`;
  return `${row.action} ${id}`;
}

/**
 * The suggested category's id when the line still names it: a name lookup could land on
 * another category with the same name.
 */
function keptSuggestion(row: BankTransactionRow, category: string): string | null {
  const suggested = row.suggestedCategory;
  if (suggested === null || suggested.name === null) return null;
  return sameName(suggested.name, category) ? String(suggested.id) : null;
}

function amount(value: number): string {
  return value.toFixed(2);
}

/** `# error:` lines on top of the file, replacing the ones from the previous round. */
export function withErrors(text: string, errors: readonly string[]): string {
  const kept = text.split('\n').filter((line) => !line.startsWith(ERROR_MARK));
  const marks = errors.flatMap((error) => error.split('\n')).map((line) => `${ERROR_MARK}${line}`);
  return [...marks, ...kept].join('\n');
}

const PIPE = / \|(?: |$)/;
const LINE = /^(\S+)\s+(\S+)(?:\s+(\d+(?:,\d+)*))?\s+(\S+)\s+(\S+)(?:\s+(.*?))?\s*$/;

/**
 * The command lines as a selection (the same one `--plan` makes), or every syntax problem found.
 * Comments and blank lines are skipped. A `notes:` or `tags:` line belongs to the command line above it.
 * The rules shared with `--plan` (value, category, candidates, which actions take notes) are checked
 * later by `planSelection`; here only what the line format adds: the bank date and where notes go.
 */
export function parseEditFile(
  text: string,
  bankTransactions: readonly BankTransactionRow[],
): { items: ImportPlanItem[]; errors: string[] } {
  const items: ImportPlanItem[] = [];
  const errors: string[] = [];
  const seen = new Set<BankTransactionRow>();
  // The item of the last command line; 'failed' when that line was refused, so its notes add no second error.
  let last: ImportPlanItem | 'failed' | null = null;
  text.split('\n').forEach((raw, index) => {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) return;
    const field = line.startsWith(NOTES_MARK) ? 'notes' : line.startsWith(TAGS_MARK) ? 'tags' : null;
    if (field !== null) {
      if (last === 'failed') return;
      const value = line.slice((field === 'notes' ? NOTES_MARK : TAGS_MARK).length).trim();
      const problem = attachField(last, field, value, index + 1);
      if (problem !== null) errors.push(problem);
      return;
    }
    const parsed = parseLine(line, index + 1, bankTransactions);
    if (typeof parsed === 'string') {
      errors.push(parsed);
      last = 'failed';
    } else if (seen.has(parsed.row)) {
      errors.push(t('importEditMoreThanOneLine', parsed.item.id ?? ''));
      last = 'failed';
    } else {
      seen.add(parsed.row);
      items.push(parsed.item);
      last = parsed.item;
    }
  });
  return { items, errors };
}

/**
 * Sets the notes or the tags (comma-separated; empty clears them) of the command line above, or says
 * why the line has none to go to.
 */
function attachField(item: ImportPlanItem | null, field: 'notes' | 'tags', text: string, lineNumber: number): string | null {
  const mark = field === 'notes' ? NOTES_MARK : TAGS_MARK;
  if (item === null) return t('importEditFieldWithoutCommand', t('importEditLine', lineNumber), mark);
  if (item[field] !== null) return t('importEditFieldTwice', item.id ?? '', mark);
  if (field === 'notes') item.notes = text;
  else item.tags = text.split(',').map((tag) => tag.trim()).filter((tag) => tag !== '');
  return null;
}

function parseLine(
  line: string,
  lineNumber: number,
  bankTransactions: readonly BankTransactionRow[],
): { row: BankTransactionRow; item: ImportPlanItem } | string {
  const where = t('importEditLine', lineNumber);
  // The line is trimmed, so an empty description leaves the pipe last: "... |".
  const pipe = PIPE.exec(line);
  const head = pipe === null ? line : line.slice(0, pipe.index);
  const description = pipe === null ? '' : line.slice(pipe.index + pipe[0].length).trim();
  const match = LINE.exec(head);
  if (match === null || pipe === null) {
    return t('importEditExpectedLine', where);
  }
  const [, command = '', prefix = '', entryText, date, valueText = '', categoryText = ''] = match;
  const action = SELECTION_ACTIONS.find((name) => name === command);
  if (action === undefined) return t('importEditUnknownCommand', where, command, SELECTION_ACTIONS.join(', '));
  const row = matchPrefix(bankTransactions, prefix, t('importEditPrefixFlag', where));
  if (typeof row === 'string') return row;
  const id = row.id ?? prefix;
  if (entryText !== undefined && action !== 'conciliate') return t('importEditOnlyConciliateEntryId', id);
  if (date !== row.date) return t('importEditDateMustBeBankDate', id, row.date ?? '-');
  const value = parseAmount(valueText);
  if (value === undefined) return t('importEditValueNotNumber', id, valueText);
  const item: ImportPlanItem = {
    id,
    action,
    category: null,
    value,
    description: null,
    transferAccount: null,
    link: { kind: 'none' },
    notes: null,
    tags: null,
  };
  if (action === 'import') {
    // Empty: the suggested description, then the bank text (planImport).
    if (description !== '') item.description = description;
    const mark = categoryText.indexOf(TRANSFER_MARK.trim());
    const category = (mark === -1 ? categoryText : categoryText.slice(0, mark)).trim();
    if (category !== '') item.category = keptSuggestion(row, category) ?? category;
    const account = mark === -1 ? '' : categoryText.slice(mark + TRANSFER_MARK.trim().length).trim();
    if (mark !== -1 && account === '') return t('importEditTransferAccountMissing', id);
    if (account !== '') item.transferAccount = account;
  }
  if (action === 'conciliate' && entryText !== undefined) {
    const ids: number[] = [];
    for (const text of entryText.split(',')) {
      const read = readEntryId(text);
      if ('error' in read) return `${id}: ${read.error}`;
      ids.push(read.entry);
    }
    if (new Set(ids).size !== ids.length) return t('importEditRepeatedEntry', id);
    const group = entryGroup(ids);
    const [entry] = ids;
    if (group !== null) item.link = { kind: 'group', entries: group };
    else if (entry !== undefined) item.link = { kind: 'one', entry };
  }
  return { row, item };
}
