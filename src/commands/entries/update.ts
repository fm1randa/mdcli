import chalk from 'chalk';
import { logger } from '../../utils/logger.js';
import { exitWithError } from '../../utils/action.js';
import { t } from '../../lib/i18n/index.js';
import { updateEntry, fetchEntry } from '../../lib/api.js';
import { resolveReferenceListOrThrow, resolveReferenceOrThrow } from '../../lib/reference.js';
import { describeCategoryTypeMismatch, findCategory, resolveEntryCategory } from './category.js';
import type { Category, CreateEntryResponse, Entry, UpdateEntryPayload } from '../../types/index.js';
import { parseEntryType, warnScheduledAlias } from './create.js';
import { describeStatus } from './format.js';
import { formatCurrency } from '../../utils/currency.js';
import { loadAccountSymbol } from '../../lib/currencies.js';
import { prepareWriteReport } from '../../lib/write-report.js';
import { describeScope, resolveSeriesScope, type SeriesScope } from './series.js';
import { signForType } from './type.js';
import { buildTransferPayload, clearEffective, keepUnconfirmed } from './update-transfer.js';
import { parseEntryId } from './entry-id.js';
import { buildEntryStatus, type EntryStatusFlags } from './status.js';
import { checkUnreconcile } from './unreconcile.js';
import { parseAmount } from '../../utils/parse.js';
import { moveEntry, moveTransfer } from './update-account.js';

/** The type rules outcome for an ordinary (non-transfer) entry. */
interface ResolvedEntryType {
  /** The final tipo the entry will be saved with: d, r, or p. */
  tipo: 'd' | 'r' | 'p';
  /** The sign to apply to value fields: +1 for r, -1 for d, 0 for p (keep as-is). */
  sign: 1 | -1 | 0;
  /** Whether estorno should be false (type chosen/changed) or preserve existing. */
  estorno: boolean;
}

/** The new category's tipo for an ordinary entry: only an invoice payment takes a transfer category, so one exits here. */
function ordinaryCategoryTipo(category: Category | null, entryId: number): 'd' | 'r' | undefined {
  if (category === null) return undefined;
  if (category.tipo === 't') {
    exitWithError(t('errorCategoryOnlyTransfers', category.nome, category.id, entryId));
  }
  return category.tipo;
}

/**
 * Resolves the final entry type, sign, and estorno for an ordinary entry,
 * applying the web app rules (md.js filterCats/changeTipo/Tt):
 * - final type = -T > new category's type > current type (p is locked)
 * - sign = +1 for r, -1 for d (p keeps its own sign)
 * - estorno = false when -T is given OR type changes; else keep existing
 * Validates category-type mismatches and refuses transfers before PUT.
 */
async function resolveEntryType(
  entryId: number,
  existing: Entry,
  currentTipo: ResolvedEntryType['tipo'],
  requestedType: 'd' | 'r' | 't' | undefined,
  replacementCategory: Category | null,
  findCategory: (id: number) => Promise<Category | null>,
): Promise<ResolvedEntryType> {
  const newCategory = replacementCategory;

  // Invoice payments (tipo p) are locked: cannot change type, only transfer
  // category. The type stays p, so the sign and estorno stay as they are.
  if (currentTipo === 'p') {
    if (requestedType !== undefined) {
      exitWithError(t('errorInvoicePaymentTypeChange'));
    }
    if (newCategory !== null && newCategory.tipo !== 't') {
      exitWithError(t('errorInvoicePaymentCategory', entryId));
    }
    return { tipo: 'p', sign: signForType('p'), estorno: existing.estorno ?? false };
  }

  // An ordinary entry cannot become a transfer: it would carry tipo t with no
  // destination account, and update refuses such an entry ever after.
  if (requestedType === 't') {
    exitWithError(t('errorEntryNotTransfer', entryId));
  }
  const categoryTipo = ordinaryCategoryTipo(newCategory, entryId);

  // Final type: -T > new category's type > current type.
  const finalType = requestedType ?? categoryTipo ?? currentTipo;
  if (newCategory !== null && newCategory.tipo !== finalType) {
    exitWithError(describeCategoryTypeMismatch(newCategory, finalType));
  }
  // -T alone must agree with the category the entry already has (web app rule).
  const hasReplacementCategory = replacementCategory !== null;
  if (
    (requestedType === 'd' || requestedType === 'r') &&
    !hasReplacementCategory &&
    existing.categoria !== undefined
  ) {
    const current = existing.categoria !== undefined && existing.categoria !== null ? await findCategory(existing.categoria) : null;
    if (current !== null && current.tipo !== requestedType) {
      exitWithError(describeCategoryTypeMismatch(current, requestedType));
    }
  }

  // Web app signs value from type: r -> +1, d -> -1, p keeps its sign (0).
  const sign = signForType(finalType);
  // estorno = false when -T given OR type changes; else preserve existing.
  const estorno = (requestedType !== undefined || finalType !== currentTipo) ? false : existing.estorno ?? false;

  return { tipo: finalType, sign, estorno };
}

interface UpdateOptions {
  account?: string;
  toAccount?: string;
  description?: string;
  value?: string;
  type?: string;
  category?: string;
  date?: string;
  tags?: string;
  notes?: string;
  pending?: boolean;
  confirmed?: boolean;
  reconciled?: boolean;
  unreconcile?: boolean;
  /** Deprecated alias of --pending. */
  scheduled?: boolean;
  scope?: SeriesScope;
  json?: boolean;
}

/** The accounts --account/--to-account set, shown after the save. */
interface MovedAccounts {
  origin: number;
  /** Transfers only. */
  destination?: number;
}

/** What the update saved, and the accounts it moved the entry to, when it moved it. */
interface UpdateResult {
  response: CreateEntryResponse;
  moved?: MovedAccounts;
}

/** The `--json` form: the saved entry, with the series scope when one was chosen. */
function updateJson({ response }: UpdateResult, todos: boolean | undefined): unknown {
  const scope = todos === undefined ? {} : { scope: todos ? 'following' : 'this' };
  return { ...response, ...scope };
}

/** `symbol`, the currency symbol of the entry's account. */
function printUpdate({ response, moved }: UpdateResult, symbol: string, todos: boolean | undefined): void {
  logger.success(t('entryUpdated'));
  console.log(`  ${chalk.gray(`${t('labelId')}:`)} ${response.id}`);
  console.log(`  ${chalk.gray(`${t('labelDescription')}:`)} ${response.descricao}`);
  console.log(`  ${chalk.gray(`${t('labelValue')}:`)} ${formatCurrency(response.valor, symbol)}`);
  console.log(`  ${chalk.gray(`${t('labelDate')}:`)} ${response.data}`);
  if (moved) {
    console.log(`  ${chalk.gray(`${t('labelAccount')}:`)} ${moved.origin}`);
    if (moved.destination !== undefined) console.log(`  ${chalk.gray(`${t('labelToAccount')}:`)} ${moved.destination}`);
  }
  console.log(`  ${chalk.gray(`${t('labelStatus')}:`)} ${describeStatus(response.status, response.dataPrevista ?? response.data)}`);
  if (todos !== undefined) {
    console.log(`  ${chalk.gray(`${t('labelScope')}:`)} ${describeScope(todos)}`);
  }
}

export async function updateAction(id: string, options: UpdateOptions): Promise<void> {
  const entryId = parseEntryId(id);

  const unconfirm = Boolean(options.pending || options.scheduled);
  const flags: EntryStatusFlags = {
    pending: unconfirm,
    confirmed: options.confirmed,
    reconciled: options.reconciled,
    unreconcile: options.unreconcile,
  };
  if (Object.values(flags).filter(Boolean).length > 1) {
    exitWithError(t('errorOnlyOneStatus'));
  }
  if (options.scheduled) warnScheduledAlias();

  // Reject an invalid type before resolving any option through the API.
  const requestedType = options.type === undefined ? undefined : parseEntryType(options.type);

  // Validate options that need resolution before fetching entry
  const category = options.category !== undefined ? await resolveEntryCategory(options.category) : null;
  const categoryId = category?.id ?? null;

  const tagIds = options.tags !== undefined ? (await resolveReferenceListOrThrow('tags', options.tags, 'write')).map((tag) => tag.id) : undefined;
  // Read: naming the entry's current account is not a move; update-account.ts refuses moving to an inactive one.
  const accountId = options.account !== undefined ? (await resolveReferenceOrThrow('accounts', options.account, 'read')).id : undefined;
  const toAccountId = options.toAccount !== undefined ? (await resolveReferenceOrThrow('accounts', options.toAccount, 'read')).id : undefined;

  let value: number | undefined;
  if (options.value !== undefined) {
    value = parseAmount(options.value);
    if (value === undefined) {
      exitWithError(t('errorInvalidValue', options.value));
    }
  }

  const hasChanges = options.account !== undefined ||
    options.toAccount !== undefined ||
    options.description !== undefined ||
    options.value !== undefined ||
    options.type !== undefined ||
    options.category !== undefined ||
    options.date !== undefined ||
    options.tags !== undefined ||
    options.notes !== undefined ||
    options.pending ||
    options.confirmed ||
    options.reconciled ||
    options.unreconcile ||
    options.scheduled;

  if (!hasChanges) {
    exitWithError(t('errorNoEntryChanges'));
  }

  // Fetch existing entry
  const existing = await fetchEntry(entryId);
  // The web app disables the account selectors of an entry on a closed
  // invoice (editarLancamento.html, ng-disabled=!!vm.l.fatura).
  if ((accountId !== undefined || toAccountId !== undefined) && existing.fatura) {
    exitWithError(t('errorClosedInvoiceAccount', entryId));
  }
  // The web app edits an invoice payment as a transfer (mdb.js, tipo == "t" ||
  // tipo == "p"), and one side of it is always the card being paid.
  if ((accountId !== undefined || toAccountId !== undefined) && existing.tipo === 'p') {
    exitWithError(t('errorInvoicePaymentAccounts', entryId));
  }
  if (toAccountId !== undefined && existing.tipo !== 't') {
    exitWithError(t('errorToAccountOnlyTransfersUpdate'));
  }
  const isCard = options.unreconcile === true && (await checkUnreconcile(entryId, existing)).isCard;
  const todos = resolveSeriesScope(entryId, existing, options.scope, {
    thisOnlyWarning: t('warningSeriesThisOnlyUpdate', entryId, String(existing.parcela)),
    detachedOccurrence: t('errorDetachedSeriesUpdate', entryId, String(existing.parcela)),
  });
  const choice = buildEntryStatus(flags, { existing, isCard });
  const report = await prepareWriteReport(
    options.json,
    () => loadAccountSymbol(accountId ?? existing.conta),
    (result: UpdateResult, symbol) => {
      printUpdate(result, symbol, todos);
    },
    (result) => updateJson(result, todos),
  );

  // An invoice payment (tipo p) is saved like a transfer: the ordinary payload
  // answers 400 "Erro inesperado" (real use 2026-12-21, entries update on a
  // card payment). Its type and category rules are checked first.
  if (existing.tipo === 'p') {
    await resolveEntryType(entryId, existing, 'p', requestedType, category, findCategory);
  }
  if (existing.tipo === 't' || existing.tipo === 'p') {
    if (existing.tipo === 't' && requestedType !== undefined && requestedType !== 't') {
      exitWithError(t('errorTransferToOrdinary'));
    }

    const moved = accountId !== undefined || toAccountId !== undefined
      ? await moveTransfer(entryId, existing, accountId, toAccountId)
      : undefined;
    const payload = buildTransferPayload(entryId, existing, {
      ...moved,
      description: options.description,
      value,
      date: options.date,
      categoryId,
      tagIds,
      notes: options.notes,
      status: choice,
    });
    if (todos !== undefined) payload.todos = todos;

    report({ response: await updateEntry(entryId, payload), moved: moved && { origin: moved.originId, destination: moved.destinationId } });
    return;
  }

  const resolved = await resolveEntryType(
    entryId,
    existing,
    existing.tipo ?? 'd',
    requestedType,
    category,
    findCategory,
  );
  const finalType = resolved.tipo;
  const sign = resolved.sign;
  const estorno = resolved.estorno;
  const signed = (amount: number): number => (sign === 0 ? amount : sign * Math.abs(amount));

  // Echo the whole entry back and layer the changes on top. The API rejects
  // the PUT when a field it sent us is missing from the payload, and an
  // installment carries fields the CLI never modeled - parcela, agendaId,
  // plastico, dataCompetencia, categoriaPai - so rebuilding the payload field
  // by field made every installment impossible to edit. Keys below either
  // apply an option, supply a default, or reshape a value: id can arrive as a
  // string, and status arrives as a label but has to go back as an object.
  const payload: UpdateEntryPayload = {
    ...existing,
    id: entryId,
    descricao: options.description ?? existing.descricao,
    status: { confirmado: choice.confirmado, conciliado: choice.conciliado },
    tipo: finalType,
    valor: signed(value ?? existing.valor),
    valorPrevisto: signed(value ?? existing.valorPrevisto ?? existing.valor),
    valorEfetivo: signed(value ?? existing.valorEfetivo ?? existing.valor),
    dataPrevista: options.date ?? existing.dataPrevista,
    dataEfetiva: options.date ?? existing.dataEfetiva ?? existing.dataPrevista,
    exibirCp: existing.exibirCp ?? true,
    exibirCr: existing.exibirCr ?? true,
    estorno,
    categoria: categoryId ?? existing.categoria ?? null,
    tags: tagIds ?? existing.tags ?? [],
    observacoes: options.notes ?? existing.observacoes ?? '',
    ndocumento: existing.ndocumento ?? '',
    lembrete: existing.lembrete ?? 0,
    automatico: existing.automatico ?? false,
    metaEconomia: existing.metaEconomia ?? null,
    transferencia: finalType === 'p',
  };

  // categoriaPai is the parent of categoria, and the categories endpoint does
  // not expose the parent, so a new category leaves us unable to recompute it.
  // Drop the stale one and let the server derive it.
  if (categoryId !== null) {
    delete payload.categoriaPai;
  }

  // The top-level conciliado is echoed from the entry unless a flag sets it.
  if (choice.explicit) payload.conciliado = choice.conciliado;
  if (choice.effective === 'clear') {
    clearEffective(payload, ['dataEfetiva', 'valorEfetivo']);
    // The web saves an unreconciled card purchase planned at its value (mdb.js, It).
    if (isCard) payload.valorPrevisto = payload.valor;
  } else if (choice.effective === 'keep') {
    keepUnconfirmed(payload, existing, ['dataEfetiva', 'valorEfetivo']);
    // Moving a scheduled occurrence moves its schedule along with it (what
    // the tested reference patch for #65 sent).
    if (existing.agenda && options.date) {
      payload.agenda = { ...existing.agenda, primeiraData: options.date };
    }
  }
  if (accountId !== undefined) {
    await moveEntry(payload, existing, accountId, {
      date: options.date,
      flags,
    });
  }
  // todos: true is the web app's "Neste e em todos na sequência": the server
  // applies the change to this and the following occurrences and splits the
  // series, leaving earlier ones untouched. false is "Apenas neste".
  if (todos !== undefined) payload.todos = todos;

  report({ response: await updateEntry(entryId, payload), moved: accountId === undefined ? undefined : { origin: accountId } });
}
