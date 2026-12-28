import { describe, expect, test } from 'bun:test';
import { git } from '../scripts/git.js';
import { warmEslint } from './eslint-shared.js';

// Typed rules must read src/, bin/ and scripts/ with the options of tsconfig.src.json,
// where an indexed read is `T | undefined`. Under the root tsconfig.json it is
// `T`, and a rule passes a switch that forgets the absent item (#474).
const eslint = await warmEslint();
const ROOT = `${import.meta.dir}/..`;
const RULE = '@typescript-eslint/switch-exhaustiveness-check';

async function lines(code: string, filePath: string): Promise<number[]> {
  const [result] = await eslint.lintText(code, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId === RULE ? [m.line] : []));
}

function firstKind(...extraCases: string[]): string {
  return [
    "export function first(kinds: ('a' | 'b')[]): number {",
    '  const [kind] = kinds;',
    '  switch (kind) {',
    "    case 'a': return 1;",
    "    case 'b': return 2;",
    ...extraCases,
    '  }',
    '  return 0;',
    '}',
    '',
  ].join('\n');
}

describe('typed lint reads src/, bin/ and scripts/ with noUncheckedIndexedAccess', () => {
  for (const area of ['src/lib/normalize.ts', 'bin/cli.ts', 'scripts/risk.ts']) {
    test(`sees the undefined of an indexed read in ${area}`, async () => {
      expect(await lines(firstKind(), area)).toEqual([3]);
      expect(await lines(firstKind('    case undefined: return 3;'), area)).toEqual([]);
    });
  }

  test('catches the switch firefox.ts carried on main at b901665', async () => {
    const path = 'src/lib/browser-session/firefox.ts';
    expect(await lines(await git(['show', `b901665:${path}`], ROOT), path)).toEqual([58]);
  });
});
