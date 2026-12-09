import { fetchWebConfig } from '../../../lib/api.js';
import { t } from '../../../lib/i18n/index.js';
import { asRecord } from '../../../lib/payload.js';
import { usageSettingsOf, type UsageSettings } from '../../../lib/usage-settings.js';
import { exitWithError } from '../../../utils/action.js';

/**
 * The web's automatic linking setting (`v2_conciliacao.c`, mdb.js 21526-21530): 1 never, 2 the same
 * date, 3 up to one day apart, 4 up to two days apart (the default).
 */
const AUTO_LINK_MODES = ['never', 'same-day', '1-day', '2-days'] as const;
export type AutoLinkMode = (typeof AUTO_LINK_MODES)[number];

/** Where a setting came from: a flag, the saved web preference, or the web default for a key never saved. */
type SettingSource = 'preferences' | 'default' | 'flag';

/** A setting's value and where it came from. */
interface ImportSetting<T> {
  value: T;
  source: SettingSource;
}

/** The import settings the web keeps in the user's preferences, as each run uses them. */
export interface ImportSettings {
  /** How far apart (in days) an Entry may be from a Bank Transaction to link on its own. */
  autoLink: ImportSetting<AutoLinkMode>;
  /** `importArq.r`: the learned rules fill category, description, tags and transfer. */
  rules: ImportSetting<boolean>;
  /** `v2_conciliacao.ia`: the AI suggests a category. The web asks it only with the rules on (mdb.js 22543). */
  ai: ImportSetting<boolean>;
  /** `importArq.obs`: "Salvar descrição original como Observações". */
  notes: ImportSetting<boolean>;
}

/** What the run reads besides the settings it reports. */
export interface ImportPreferences extends ImportSettings {
  /**
   * The account's usage settings (`usuario.conta.config`): the plan refuses an Entry they require a
   * field of, and the commit copies the bank description to `observacoes` only with the "Observações"
   * field on (mdb.js 22146-22149).
   */
  usage: UsageSettings;
}

/** Which flag sets each setting for this run. Undefined follows the saved preference. */
export interface ImportPreferenceFlags {
  autoLink?: AutoLinkMode;
  rules?: boolean;
  ai?: boolean;
  notesFromDescription?: boolean;
}

/** The web defaults: `getConfig("v2_conciliacao", {c: 4, ia: 1})` and `getConfig("importArq", {r: true, obs: false})`. */
export const DEFAULT_PREFERENCES: ImportPreferences = {
  autoLink: { value: '2-days', source: 'default' },
  rules: { value: true, source: 'default' },
  ai: { value: true, source: 'default' },
  notes: { value: false, source: 'default' },
  usage: {},
};

/**
 * The saved import preferences, read like the web: getConfig merges each saved key over the default
 * (mdb.js 49696-49701), and the web tests each value for truthiness. A key never saved keeps the
 * default and says so. A session state that cannot be read (src/lib/web-session.ts) rejects (#407); one
 * without the usage settings object reads them as all off, as the import did before #435.
 */
export async function readImportPreferences(): Promise<ImportPreferences> {
  const mdconfig = await fetchWebConfig();
  const usuario = asRecord(mdconfig.usuario);
  const mdweb = asRecord(asRecord(usuario?.config)?.mdweb);
  const linking = asRecord(mdweb?.v2_conciliacao) ?? {};
  const file = asRecord(mdweb?.importArq) ?? {};
  return {
    autoLink: saved(linking.c, autoLinkMode, DEFAULT_PREFERENCES.autoLink),
    rules: saved(file.r, Boolean, DEFAULT_PREFERENCES.rules),
    ai: saved(linking.ia, Boolean, DEFAULT_PREFERENCES.ai),
    notes: saved(file.obs, Boolean, DEFAULT_PREFERENCES.notes),
    usage: usageSettingsOf(mdconfig) ?? {},
  };
}

/** Each flag overrides its own setting for this run only; nothing is written back to the preferences. */
export function resolveImportPreferences(preferences: ImportPreferences, flags: ImportPreferenceFlags): ImportPreferences {
  const flagged = <T>(value: T | undefined, setting: ImportSetting<T>): ImportSetting<T> =>
    value === undefined ? setting : { value, source: 'flag' };
  return {
    autoLink: flagged(flags.autoLink, preferences.autoLink),
    rules: flagged(flags.rules, preferences.rules),
    ai: flagged(flags.ai, preferences.ai),
    notes: flagged(flags.notesFromDescription, preferences.notes),
    usage: preferences.usage,
  };
}

/** The settings a run reports, without what only the commit reads. */
export function reportedSettings(preferences: ImportPreferences): ImportSettings {
  const { autoLink, rules, ai, notes } = preferences;
  return { autoLink, rules, ai, notes };
}

/** The AI runs only when both it and the rules are on, as the web's `At()` checks (mdb.js 22543). */
export function aiEnabled(preferences: ImportSettings): boolean {
  return preferences.rules.value && preferences.ai.value;
}

/** The day shifts each mode tries, in the web's order (`rt`, mdb.js 21671-21718). */
export function autoLinkShifts(mode: AutoLinkMode): readonly number[] {
  if (mode === 'never') return [];
  if (mode === 'same-day') return [0];
  if (mode === '1-day') return [0, 1, -1];
  return [0, 1, -1, 2, -2];
}

function saved<T>(value: unknown, read: (value: unknown) => T, fallback: ImportSetting<T>): ImportSetting<T> {
  return value === undefined ? fallback : { value: read(value), source: 'preferences' };
}

/** The web compares `c` with `==` to 1, 2 and 3; any other value tries every shift. */
function autoLinkMode(value: unknown): AutoLinkMode {
  if (value === 1 || value === '1') return 'never';
  if (value === 2 || value === '2') return 'same-day';
  if (value === 3 || value === '3') return '1-day';
  return '2-days';
}

/** The --auto-link value, checked before any request. */
export function parseAutoLink(input: string | undefined): AutoLinkMode | undefined {
  if (input === undefined) return undefined;
  const mode = AUTO_LINK_MODES.find((item) => item === input);
  if (mode === undefined) exitWithError(t('errorAutoLinkMode', input, AUTO_LINK_MODES.join(', ')));
  return mode;
}

/** One line per setting the matching and the suggestions follow (linking mode, rules, AI), each with where it came from. */
export function settingNotes(settings: ImportSettings): string[] {
  const notes = [t('importSettingAutoLink', t(AUTO_LINK_LABELS[settings.autoLink.value]), settingOrigin(settings.autoLink.source))];
  notes.push(t(settings.rules.value ? 'importSettingRulesOn' : 'importSettingRulesOff', settingOrigin(settings.rules.source)));
  if (!settings.rules.value && settings.ai.value) notes.push(t('importSettingAiNeedsRules', settingOrigin(settings.ai.source)));
  else notes.push(t(settings.ai.value ? 'importSettingAiOn' : 'importSettingAiOff', settingOrigin(settings.ai.source)));
  return notes;
}

const AUTO_LINK_LABELS = {
  never: 'importAutoLinkNever',
  'same-day': 'importAutoLinkSameDay',
  '1-day': 'importAutoLink1Day',
  '2-days': 'importAutoLink2Days',
} as const;

/** Where a setting came from, as the overwrite notes say it: nothing for a flag. */
export function settingOrigin(source: SettingSource): string {
  if (source === 'flag') return t('importSettingFlagOrigin');
  if (source === 'default') return t('importOverwriteDefaultOrigin');
  return t('importOverwritePreferenceOrigin');
}
