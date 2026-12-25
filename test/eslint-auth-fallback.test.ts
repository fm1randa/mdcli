import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { warmEslint } from './eslint-shared.js';

// Lints src/commands/auth/methods.ts with the repo's real eslint.config.js: a
// fallback login choice added to the list without a case in the switch must
// fail the lint instead of falling through to the cancel path.
const eslint = await warmEslint();

const FILE = 'src/commands/auth/methods.ts';
const SWITCH_RULE = '@typescript-eslint/switch-exhaustiveness-check';
const source = readFileSync(new URL(`../${FILE}`, import.meta.url), 'utf8');
// The manual choice's line, copied under a new value: the list gains a choice
// that the switch does not name.
const manualChoice = /^ +\{ value: 'manual',.*\n/m.exec(source)?.[0] ?? '';
const withNewChoice = source.replace(manualChoice, `${manualChoice.replace("'manual'", "'safari'")}${manualChoice}`);
const switchLine = source.split('\n').findIndex((line) => line.includes('switch (fallbackChoice)')) + 1;

async function switchMessages(code: string): Promise<{ line: number; text: string }[]> {
  const [result] = await eslint.lintText(code, { filePath: FILE });
  const fatal = result?.messages.find((message) => message.fatal);
  if (!result || fatal) throw new Error(fatal?.message ?? 'no lint result');
  return result.messages.flatMap((message) =>
    message.ruleId === SWITCH_RULE ? [{ line: message.line, text: message.message }] : [],
  );
}

describe('auth fallback prompt switch', () => {
  test('every fallback choice has a case, and a new choice without one is reported', async () => {
    expect(manualChoice).toContain("value: 'manual'");
    expect(await switchMessages(source)).toEqual([]);
    const reported = await switchMessages(withNewChoice);
    expect(reported.map(({ line }) => line)).toEqual([switchLine + 1]);
    expect(reported[0]?.text).toContain('"safari"');
  });
});
