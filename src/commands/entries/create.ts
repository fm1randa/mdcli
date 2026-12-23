import chalk from 'chalk';
import { logger } from '../../utils/logger.js';
import { exitWithError } from '../../utils/action.js';
import { t } from '../../lib/i18n/index.js';
import { createEntry, isCreditCard } from '../../lib/api.js';
import { resolveReferenceListOrThrow, resolveReferenceOrThrow } from '../../lib/reference.js';
import { describeCategoryTypeMismatch, resolveEntryCategory } from './category.js';
import type { CreateEntryPayload } from '../../types/index.js';
import { describeStatus } from './format.js';
import { formatCurrency } from '../../utils/currency.js';
import { loadCurrencySymbol } from '../../lib/currencies.js';
import { prepareWriteReport } from '../../lib/write-report.js';
import { getCurrentMonthRange, isCalendarDate, now, toLocalDateString } from '../../lib/dates.js';
import { resolveCardDueDate } from './card-invoice.js';
import { cardEntryLookup } from './card-entries.js';
import { resolveCreatedEntryId, scheduledEntryLookup, type ResolvedCreateEntry } from './entry-id.js';
import { signForType } from './type.js';
import { cardPaymentFields, checkCardPaymentCategory, defaultTransferCategory, resolveTransferDestination } from './create-transfer.js';
import { intervalLabel, parseSchedule, type Schedule, type ScheduleOptions } from './schedule.js';
import { parseAmount } from '../../utils/parse.js';
import { buildEntryStatus, statusRequest, type EntryStatusFlags } from './status.js';
import { parseSavingsGoalId, resolveSavingsGoalLink } from './create-savings-goal.js';
import { checkRequiredFields, checkSubcategoryRequired, parseEntryFields, type EntryFieldOptions } from './entry-fields.js';
import { loadUsageSettings } from '../../lib/usage-settings.js';

interface CreateOptions extends ScheduleOptions, EntryFieldOptions {
  account: string;
  description: string;
  value: string;
  type?: string;
  toAccount?: string;
  category?: string;
  date?: string;
  tags?: string;
  notes?: string;
  pending?: boolean;
  /** Deprecated alias of --pending (#74 shipped it before the status fix). */
  scheduled?: boolean;
  confirmed?: boolean;
  invoice?: string;
  savingsGoal?: string;
  dryRun?: boolean;
  json?: boolean;
}

const TYPE_MAP: Record<string, 'd' | 'r' | 't'> = {
  expense: 'd',
  income: 'r',
  transfer: 't',
  d: 'd',
  r: 'r',
  t: 't',
};

function parseTypeOption(type: string): 'd' | 'r' | 't' | undefined {
  return TYPE_MAP[type.toLowerCase()];
}

/** The entry type -T names, expense by default. A typo is refused, never guessed. */
export function parseEntryType(input: string): 'd' | 'r' | 't' {
  const tipo = parseTypeOption(input);
  if (tipo === undefined) {
    exitWithError(t('errorUnknownEntryType', input));
  }
  return tipo;
}

/** --scheduled is the deprecated --pending. */
function statusFlags(options: CreateOptions): EntryStatusFlags {
  return { pending: Boolean(options.pending || options.scheduled), confirmed: options.confirmed };
}

/** Checks that need no API call, so a bad command never reaches the network. */
function checkOptions(options: CreateOptions, tipo: 'd' | 'r' | 't'): void {
  if (tipo === 't' && !options.toAccount) {
    exitWithError(t('errorTransferNeedsDestination'));
  }
  if (tipo !== 't' && options.toAccount) {
    exitWithError(t('errorToAccountOnlyTransfers'));
  }
  if (tipo !== 't' && options.savingsGoal !== undefined) {
    exitWithError(t('errorSavingsGoalOnlyTransfers'));
  }
  if (tipo !== 't' && !options.category) {
    exitWithError(t('errorCategoryRequiredForEntry'));
  }
  statusRequest(statusFlags(options), 'create');
}

export async function createAction(options: CreateOptions): Promise<void> {
  const value = parseAmount(options.value);
  if (value === undefined) {
    exitWithError(t('errorInvalidValue', options.value));
  }

  const tipo = parseEntryType(options.type ?? 'expense');
  checkOptions(options, tipo);
  const savingsGoalId = options.savingsGoal === undefined ? undefined : parseSavingsGoalId(options.savingsGoal);
  const entryFields = parseEntryFields(options);

  const createdAt = now();
  const dateStr = options.date ?? toLocalDateString(createdAt);
  if (!isCalendarDate(dateStr)) {
    exitWithError(t('errorInvalidDate'));
  }
  // Only income is positive: the web app sends expenses and transfers (from
  // the origin side) as negative values.
  const finalValue = signForType(tipo) * Math.abs(value);
  const schedule = parseSchedule(options, finalValue, dateStr);

  const account = await resolveReferenceOrThrow('accounts', options.account, 'write');
  const accountId = account.id;
  const settings = await loadUsageSettings();

  const category = options.category ? await resolveEntryCategory(options.category) : null;
  let categoryId = category?.id ?? null;
  if (category !== null) {
    // The web app's picker only offers categories of the entry's type, and
    // changing the type clears the category (md.js, filterCats/changeTipo): a
    // mismatched pair never reaches the API there.
    if (tipo !== 't' && category.tipo !== tipo) {
      exitWithError(describeCategoryTypeMismatch(category, tipo));
    }
    checkSubcategoryRequired(settings, category);
  }
  const tagIds = options.tags ? (await resolveReferenceListOrThrow('tags', options.tags, 'write')).map((tag) => tag.id) : [];

  // Credit card accounts reject the payload unless dataCompetencia is present.
  // Regular accounts already work without it, so only cards get the extra field.
  const isCardAccount = isCreditCard(account);
  if (options.invoice && !isCardAccount) {
    exitWithError(t('errorInvoiceOnlyCards'));
  }
  // A card purchase's competence is its purchase date (--date): the web has no separate one there.
  if (entryFields.dataCompetencia !== undefined && isCardAccount) {
    exitWithError(t('errorAccrualDateOnCard'));
  }
  checkRequiredFields(settings, entryFields, { tipo, isCard: isCardAccount });
  const unconfirmed = statusFlags(options).pending;
  if (options.scheduled) warnScheduledAlias();
  if (isCardAccount && (unconfirmed || options.confirmed)) {
    // The web app has no Confirmado toggle for card purchases, only Conciliado:
    // a purchase sits unreconciled on its invoice until the invoice is paid.
    console.error(
      chalk.yellow('⚠'),
      t('warningCardPurchaseStatus', unconfirmed ? '--pending' : '--confirmed')
    );
  }

  const destination = tipo === 't'
    ? await resolveTransferDestination(account, options.toAccount ?? '')
    : null;
  const destinationId = destination?.id ?? null;
  const paidCard = destination !== null && isCreditCard(destination) ? destination : null;
  if (paidCard !== null && entryFields.dataCompetencia !== undefined) {
    exitWithError(t('errorAccrualDateOnCard'));
  }
  if (paidCard !== null && category !== null) checkCardPaymentCategory(category);
  if (destination !== null && categoryId === null) {
    categoryId = await defaultTransferCategory(destination);
  }
  const savingsGoalLink = destinationId !== null && savingsGoalId !== undefined
    ? await resolveSavingsGoalLink(savingsGoalId, accountId, destinationId)
    : {};

  // Card purchases belong to an open invoice: the web app sends the purchase
  // date as dataCompetencia, the invoice due date as dataPrevista, and leaves
  // them unreconciled. Sending the purchase date as dataPrevista pins them
  // to the nearest (often already closed) invoice instead (#17).
  const cardDueDate = isCardAccount
    ? await resolveCardDueDate(account, dateStr, options.invoice)
    : null;

  // Status rules (and why) live in status.ts, shared with update.
  const { confirmado, conciliado, effective } = buildEntryStatus(statusFlags(options), { op: 'create', isCard: isCardAccount });
  const hasEffective = effective === 'set';
  const total = schedule?.total ?? finalValue;
  // For installments the effective value is the first installment's.
  const effectiveValue = schedule?.parcelas?.[0].valor ?? finalValue;
  const { startDate: monthStart, endDate: monthEnd } = getCurrentMonthRange();

  const payload: CreateEntryPayload = {
    descricao: options.description,
    tipo,
    status: { confirmado, conciliado },
    exibirCp: true,
    exibirCr: true,
    automatico: false,
    lembrete: 0,
    anexos: [],
    ...(schedule && { agenda: schedule.agenda }),
    ...(schedule?.parcelas && { parcelas: schedule.parcelas }),
    '#': null,
    // A transfer names both accounts and no conta, as the web app sends it.
    ...(destinationId === null
      ? { conta: accountId.toString() }
      : { contaOrigem: accountId, contaDestino: destinationId }),
    inicio: monthStart,
    fim: monthEnd,
    i: 'm',
    valor: total,
    data: createdAt.toISOString(),
    base: null,
    categoria: categoryId,
    metaEconomia: null,
    ...savingsGoalLink,
    observacoes: options.notes ?? '',
    tags: tagIds,
    transferencia: destinationId !== null,
    conciliado,
    dataEfetiva: hasEffective ? dateStr : null,
    ...entryFields,
    ...(isCardAccount && { dataCompetencia: dateStr }),
    ...(paidCard && (await cardPaymentFields(paidCard, dateStr, schedule?.agenda))),
    dataPrevista: cardDueDate ?? dateStr,
    valorEfetivo: hasEffective ? effectiveValue : null,
    valorPrevisto: total,
    // The destination half of a same-currency transfer mirrors the origin.
    ...(destinationId !== null && {
      valorT: Math.abs(total),
      valorPrevistoT: Math.abs(total),
      valorEfetivoT: hasEffective ? Math.abs(total) : null,
    }),
  };

  if (options.dryRun) {
    console.log(JSON.stringify(payload, null, 2));
    console.error(chalk.blue('ℹ'), t('entriesCreateDryRunNote'));
    return;
  }

  const report = await prepareWriteReport(options.json, () => loadCurrencySymbol(account.moeda), (response: ResolvedCreateEntry, symbol) => {
    reportCreate(response, schedule, destinationId, symbol);
  });
  const created = await createEntry(payload);
  const lookup = cardDueDate
    ? cardEntryLookup({ id: accountId, dueDate: cardDueDate, description: options.description, value: effectiveValue })
    : scheduledEntryLookup({ accountId, date: dateStr, description: options.description, value: effectiveValue });
  report(await resolveCreatedEntryId(created, lookup));
}

export function warnScheduledAlias(): void {
  console.error(chalk.yellow('⚠'), t('warningScheduledAlias'));
}

function describeSchedule(schedule: Schedule, symbol: string): string {
  const { agenda, parcelas } = schedule;
  const every = t('scheduleEvery', intervalLabel(agenda.intervalo), agenda.frequencia);
  if (!parcelas) {
    const timesLabel = agenda.quantidade === -1 ? t('scheduleInfinite') : t('scheduleTimes', agenda.quantidade);
    return `${every}, ${timesLabel}`;
  }
  const [firstInstallment, ...laterInstallments] = parcelas;
  const first = firstInstallment.valor;
  const rest = (laterInstallments.at(-1) ?? firstInstallment).valor;
  const split = first === rest
    ? `${parcelas.length}x ${formatCurrency(rest, symbol)}`
    : `1x ${formatCurrency(first, symbol)} + ${parcelas.length - 1}x ${formatCurrency(rest, symbol)}`;
  const start = agenda.inicial > 1 ? t('scheduleStartingAtInstallment', agenda.inicial) : '';
  return `${split} (${every}${start})`;
}

function reportCreate(response: ResolvedCreateEntry, schedule: Schedule | undefined, destinationId: number | null, symbol: string): void {
  logger.success(t('entryCreated'));
  console.log(`  ${chalk.gray(`${t('labelId')}:`)} ${response.id}`);
  console.log(`  ${chalk.gray(`${t('labelDescription')}:`)} ${response.descricao}`);
  console.log(`  ${chalk.gray(`${t('labelValue')}:`)} ${formatCurrency(response.valor, symbol)}`);
  console.log(`  ${chalk.gray(`${t('labelDate')}:`)} ${response.data}`);
  if (destinationId !== null) {
    console.log(`  ${chalk.gray(`${t('labelToAccount')}:`)} ${destinationId}`);
  }
  console.log(`  ${chalk.gray(`${t('labelStatus')}:`)} ${describeStatus(response.status, response.dataPrevista ?? response.data)}`);
  if (schedule) {
    const label = schedule.parcelas ? `${t('labelInstallments')}:` : `${t('labelRecurrence')}:`;
    console.log(`  ${chalk.gray(label)} ${describeSchedule(schedule, symbol)}`);
  }
}
