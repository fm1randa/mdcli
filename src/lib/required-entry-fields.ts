import { settingOn, type UsageSettingKey, type UsageSettings } from './usage-settings.js';

/** An entry field a usage setting can make required, as the web's entry payload names it. */
export type RequiredEntryField = 'ndocumento' | 'contato' | 'centro' | 'forma' | 'projeto';

/** Where the entry is written: the entry form (`entries create`) or the file import. */
export type EntryOrigin = 'form' | 'import';

/** What the rule reads of the entry besides its fields. */
export interface RequiredFieldsEntry {
  tipo: 'd' | 'r' | 't';
  isCard: boolean;
}

interface Requirement {
  field: RequiredEntryField;
  setting: UsageSettingKey;
  applies: (entry: RequiredFieldsEntry, origin: EntryOrigin) => boolean;
}

const notTransfer = (entry: RequiredFieldsEntry): boolean => entry.tipo !== 't';

/**
 * The web's rule, from its import row check (mdb.js 22106-22116): contact, center and project on
 * every entry but a transfer, the payment method on every entry outside a credit card. That check
 * has no document number, so the import does not require it; the CLI's entry form requires it on
 * every entry, as #420 decided.
 */
const REQUIREMENTS: readonly Requirement[] = [
  { field: 'ndocumento', setting: 'ndocumentoO', applies: (_entry, origin) => origin === 'form' },
  { field: 'contato', setting: 'contatosO', applies: notTransfer },
  { field: 'centro', setting: 'centrosO', applies: notTransfer },
  { field: 'forma', setting: 'formasO', applies: (entry) => !entry.isCard },
  { field: 'projeto', setting: 'projetosO', applies: notTransfer },
];

/** A required field the entry lacks, with the setting that requires it. */
export interface MissingField {
  field: RequiredEntryField;
  setting: UsageSettingKey;
}

/** The fields the usage settings require and `fields` leaves out, in a fixed order. */
export function missingRequiredFields(
  settings: UsageSettings,
  fields: Partial<Record<RequiredEntryField, unknown>>,
  entry: RequiredFieldsEntry,
  origin: EntryOrigin,
): MissingField[] {
  return REQUIREMENTS
    .filter(({ field, setting, applies }) => applies(entry, origin) && settingOn(settings, setting) && fields[field] === undefined)
    .map(({ field, setting }) => ({ field, setting }));
}
