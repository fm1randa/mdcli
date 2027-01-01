import { t } from '../../lib/i18n/index.js';
import { isCalendarDate } from '../../lib/dates.js';
import { settingOn, type UsageSettings } from '../../lib/usage-settings.js';
import { missingRequiredFields, type RequiredEntryField, type RequiredFieldsEntry } from '../../lib/required-entry-fields.js';
import { exitWithError } from '../../utils/action.js';
import { parseId } from '../../utils/parse.js';
import type { ReadCategory } from '../../lib/api/registry-contract.js';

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

/** The registry ID flags: the payload field and the flag. */
const REGISTRY_FIELDS: ReadonlyArray<{ field: RegistryField; option: keyof EntryFieldOptions; flag: string }> = [
  { field: 'contato', option: 'contact', flag: '--contact' },
  { field: 'centro', option: 'costCenter', flag: '--cost-center' },
  { field: 'forma', option: 'paymentMethod', flag: '--payment-method' },
  { field: 'projeto', option: 'project', flag: '--project' },
];

/** The flag that sets each field the usage settings can require. */
const REQUIRED_FIELD_FLAGS: Readonly<Record<RequiredEntryField, string>> = {
  ndocumento: '--document',
  contato: '--contact',
  centro: '--cost-center',
  forma: '--payment-method',
  projeto: '--project',
};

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

/** Exits, before anything is written, when the usage settings require a field the entry lacks (src/lib/required-entry-fields.ts). */
export function checkRequiredFields(settings: UsageSettings, fields: EntryFields, entry: RequiredFieldsEntry): void {
  const missing = missingRequiredFields(settings, fields, entry, 'form').map(({ field }) => REQUIRED_FIELD_FLAGS[field]);
  if (missing.length > 0) exitWithError(t('errorRequiredEntryFields', missing.join(', ')));
}

/**
 * With "Uso obrigatório de subcategorias" on, the web's category picker hides every expense or
 * income category without a parent (mdb.js 12100-12108), so a top-level one never reaches the API.
 */
export function checkSubcategoryRequired(settings: UsageSettings, category: ReadCategory): void {
  if (category.tipo !== 't' && category.pai === undefined && settingOn(settings, 'subcategoriasObr')) {
    exitWithError(t('errorSubcategoryRequired', category.nome, category.id));
  }
}
