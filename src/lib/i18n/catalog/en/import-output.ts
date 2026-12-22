import type { ptBREntriesImportOutput as SectionType } from '../pt-BR/import-output.js';

/** Import settings output (linking mode, rules, AI, notes), in English. */
export const enEntriesImportOutput: typeof SectionType = {
  importAutoLinkOption: () =>
    'Automatic linking for this run: never, same-day, 1-day (up to ±1 day) or 2-days (up to ±2 days). Default: the saved preference',
  importRulesOption: () => 'Turn the learned rules on for this run, ignoring the saved preference',
  importNoRulesOption: () =>
    'Turn the learned rules off for this run (no rule category, description, tags or transfer; also turns the AI off)',
  importAiOption: () => 'Turn the AI category suggestion on for this run, ignoring the saved preference',
  importNoAiOption: () => 'Turn the AI category suggestion off for this run',
  importNotesOption: () =>
    "Save the bank's original description as notes for this run (needs the account's Notes field on)",
  importNoNotesOption: () => 'Do not save the original description as notes for this run',
  errorAutoLinkMode: (input, modes) => `Invalid --auto-link: "${input}". Use one of: ${modes}.`,
  importAutoLinkNever: () => 'never',
  importAutoLinkSameDay: () => 'same date',
  importAutoLink1Day: () => 'up to ±1 day',
  importAutoLink2Days: () => 'up to ±2 days',
  importSettingAutoLink: (mode, origin) => `Automatic linking: ${mode}${origin}.`,
  importSettingRulesOn: (origin) => `Learned rules on${origin}.`,
  importSettingRulesOff: (origin) =>
    `Learned rules off${origin}: no rule category, description, tags or transfer.`,
  importSettingAiOn: (origin) => `AI suggestion on${origin}.`,
  importSettingAiOff: (origin) => `AI suggestion off${origin}.`,
  importSettingAiNeedsRules: (origin) =>
    `AI suggestion on${origin}, but not used: the web only asks the AI with the learned rules on.`,
  importSettingNotesOn: (origin) => `Save original description as notes on${origin}.`,
  importSettingNotesOff: (origin) => `Save original description as notes off${origin}.`,
  importSettingFlagOrigin: () => ' (flag for this run)',
};
