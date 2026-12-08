import { fetchUsageSettings } from './api.js';
import { asRecord } from './payload.js';
import { t } from './i18n/index.js';

/** The account's usage settings ("Configurações de utilização"), keyed as the web names them (`contatosO`, `subcategoriasObr`, ...). */
export type UsageSettings = Readonly<Record<string, unknown>>;

/** The usage settings of the logged-in account; a body that is not an object is an error, never an empty set of settings. */
export async function loadUsageSettings(): Promise<UsageSettings> {
  const body: unknown = await fetchUsageSettings();
  const settings = asRecord(body);
  if (settings === null) throw new Error(t('errorUsageSettingsShape'));
  return settings;
}

/** Whether `key` is on: the web tests each setting by truthiness (`wt.contatosO && !lt.contato`, mdb.js 22106-22116). */
export function settingOn(settings: UsageSettings, key: string): boolean {
  return Boolean(settings[key]);
}
