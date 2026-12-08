import { t } from '../../lib/i18n/index.js';
import { isCalendarDate } from '../../lib/dates.js';
import { settingOn, type UsageSettings } from '../../lib/usage-settings.js';
import { exitWithError } from '../../utils/action.js';
import { parseId } from '../../utils/parse.js';
import type { Category } from '../../types/index.js';

/** The flags of the entry fields the usage settings add ("Campos adicionais" and "Campos obrigatórios"). */
export interface EntryFieldOptions {
  document?: string;
  contact?: string;
  costCenter?: string;
  paymentMethod?: string;
  project?: string;
  accrualDate?: string;
}

/** Those fields as the web's entry payload names them; a flag left out leaves its field out. */
export interface EntryFields {
  ndocumento?: string;
  contato?: number;
  centro?: number;
  forma?: number;
  projeto?: number;
  dataCompetencia?: string;
}

type RegistryField = 'contato' | 'centro' | 'forma' | 'projeto';

/** The registry ID flags: the payload field, the flag, and the usage setting that makes it required. */
const REGISTRY_FIELDS: ReadonlyArray<{ field: RegistryField; option: keyof EntryFieldOptions; flag: string; required: string }> = [
  { field: 'contato', option: 'contact', flag: '--contact', required: 'contatosO' },
  { field: 'centro', option: 'costCenter', flag: '--cost-center', required: 'centrosO' },
  { field: 'forma', option: 'paymentMethod', flag: '--payment-method', required: 'formasO' },
  { field: 'projeto', option: 'project', flag: '--project', required: 'projetosO' },
];

/** Reads the flags; an ID that is not a positive integer or a date that is not a calendar day exits before any API call. */
export function parseEntryFields(options: EntryFieldOptions): EntryFields {
  const fields: EntryFields = {};
  if (options.document !== undefined) {
    if (options.document.trim() === '') exitWithError(t('errorEmptyDocumentNumber'));
    fields.ndocumento = options.document;
  }
  for (const { field, option, flag } of REGISTRY_FIELDS) {
    const input = options[option];
    if (input === undefined) continue;
    const id = parseId(input);
    if (id === undefined) exitWithError(t('errorInvalidFieldId', flag, input));
    fields[field] = id;
  }
  if (options.accrualDate !== undefined) {
    if (!isCalendarDate(options.accrualDate)) exitWithError(t('errorInvalidAccrualDate', options.accrualDate));
    fields.dataCompetencia = options.accrualDate;
  }
  return fields;
}

/**
 * The flags the usage settings make required and the entry lacks. The web checks them as its
 * import does (mdb.js 22106-22116): contact, center and project on every entry but a transfer,
 * the payment method on every entry outside a credit card, and the document number on all.
 */
function missingRequiredFlags(settings: UsageSettings, fields: EntryFields, entry: { tipo: 'd' | 'r' | 't'; isCard: boolean }): string[] {
  const missing: string[] = [];
  if (settingOn(settings, 'ndocumentoO') && fields.ndocumento === undefined) missing.push('--document');
  for (const { field, flag, required } of REGISTRY_FIELDS) {
    const applies = field === 'forma' ? !entry.isCard : entry.tipo !== 't';
    if (applies && settingOn(settings, required) && fields[field] === undefined) missing.push(flag);
  }
  return missing;
}

/** Exits, before anything is written, when the usage settings require a field the entry lacks. */
export function checkRequiredFields(settings: UsageSettings, fields: EntryFields, entry: { tipo: 'd' | 'r' | 't'; isCard: boolean }): void {
  const missing = missingRequiredFlags(settings, fields, entry);
  if (missing.length > 0) exitWithError(t('errorRequiredEntryFields', missing.join(', ')));
}

/**
 * With "Uso obrigatório de subcategorias" on, the web's category picker hides every expense or
 * income category without a parent (mdb.js 12100-12108), so a top-level one never reaches the API.
 */
export function checkSubcategoryRequired(settings: UsageSettings, category: Category): void {
  if (category.tipo !== 't' && category.pai === undefined && settingOn(settings, 'subcategoriasObr')) {
    exitWithError(t('errorSubcategoryRequired', category.nome, category.id));
  }
}
