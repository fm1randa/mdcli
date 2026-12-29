import { fetchWebConfig } from './api.js';
import { asRecord } from './payload.js';
import { t } from './i18n/index.js';
import type { WebConfig } from './web-session.js';

/** The account's usage settings ("Configurações de utilização"), keyed as the web names them (`contatosO`, `subcategoriasObr`, ...). */
export type UsageSettings = Readonly<Record<string, unknown>>;

/**
 * The settings the CLI tests, as the web names them (Configurações de utilização, mdb.js 56961-57094).
 * A key outside this union is a typo that would read "off" and fail open, so tsc refuses it.
 */
export type UsageSettingKey =
  | 'ndocumentoO'
  | 'contatosO'
  | 'centrosO'
  | 'formasO'
  | 'projetosO'
  | 'subcategoriasObr'
  | 'senhaDelecao'
  | 'observacoes'
  | 'residuo';

/**
 * The usage settings in the session state: usuario.conta.config, which the web's configuracoesService
 * keeps as c.utilizacao (setConfigUtilizacao, mdb.js 49687-49689). The web never GETs them; its
 * /configuracoes page only saves them with PUT /usuarios/configuracoes (mdb.js 60050-60062).
 * Null when the session does not carry them as an object.
 */
export function usageSettingsOf(config: WebConfig): UsageSettings | null {
  return asRecord(asRecord(asRecord(config.usuario)?.conta)?.config);
}

/**
 * The usage settings of the logged-in account, from the session state every reader shares. A session
 * that cannot be read rejects with its own error (src/lib/web-session.ts, #410), and one without the
 * settings object is an error too, never an empty set of settings.
 */
export async function loadUsageSettings(): Promise<UsageSettings> {
  const settings = usageSettingsOf(await fetchWebConfig());
  if (settings === null) throw new Error(t('errorUsageSettingsShape'));
  return settings;
}

/** Whether `key` is on: the web tests each setting by truthiness (`wt.contatosO && !lt.contato`, mdb.js 22106-22116). */
export function settingOn(settings: UsageSettings, key: UsageSettingKey): boolean {
  return Boolean(settings[key]);
}
