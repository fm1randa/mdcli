// Checked by `bun run typecheck`, never run: each @ts-expect-error fails tsc as "unused" the day a
// usage setting key is a plain string again (#435). A typo there reads "off" and fails open: a required
// field ignored, the delete password not asked. The line after each is the positive control.
import { missingRequiredFields } from '../src/lib/required-entry-fields.js';
import { settingOn, type UsageSettingKey, type UsageSettings } from '../src/lib/usage-settings.js';

export function refusesUnknownSettingKeys(settings: UsageSettings): unknown[] {
  return [
    // @ts-expect-error the web names it contatosO, so contatoO is a typo.
    settingOn(settings, 'contatoO'),
    settingOn(settings, 'contatosO'),
    // @ts-expect-error the delete password setting is senhaDelecao.
    settingOn(settings, 'senhaExclusao'),
    settingOn(settings, 'senhaDelecao'),
  ];
}

export function refusesUnknownKeyValues(): UsageSettingKey[] {
  // @ts-expect-error a key outside the union is not a usage setting key.
  const typo: UsageSettingKey = 'subcategoriaObr';
  return [typo, 'subcategoriasObr'];
}

export function refusesUnknownRequiredFields(settings: UsageSettings): unknown[] {
  const entry = { tipo: 'd', isCard: false } as const;
  return [
    // @ts-expect-error the payload field is contato; a misspelled one would always read as missing.
    missingRequiredFields(settings, { contatos: 1 }, entry, 'form'),
    missingRequiredFields(settings, { contato: 1 }, entry, 'form'),
  ];
}
