import { describe, expect, test } from 'bun:test';
import { git } from '../scripts/git.js';
import { warmEslint } from './eslint-shared.js';

// A guard the types call impossible is dead, or the type hides what the API
// really sends (JAR-002, #480): the lint names it in src/ and bin/.
const eslint = await warmEslint();
const ROOT = `${import.meta.dir}/..`;
const RULE = '@typescript-eslint/no-unnecessary-condition';

async function lines(code: string, filePath: string): Promise<number[]> {
  const [result] = await eslint.lintText(code, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId === RULE ? [m.line] : []));
}

function plannedDate(type: string): string {
  return [
    `import type { ${type} } from '../types/index.js';`,
    `export function plannedDate(entry: ${type}): string {`,
    '  return entry.dataPrevista ?? entry.data;',
    '}',
    '',
  ].join('\n');
}

describe('no-unnecessary-condition in src/ and bin/', () => {
  test('accepts the guard on a field the API may leave out and refuses it on a required one', async () => {
    expect(await lines(plannedDate('ListedEntry'), 'src/lib/normalize.ts')).toEqual([]);
    expect(await lines(plannedDate('Entry'), 'src/lib/normalize.ts')).toEqual([3]);
  });

  // The copies whose types did not change; the others passed once the type told the truth.
  for (const [path, expected] of [
    ['bin/cli.ts', [16, 21]],
    ['src/commands/entries/import/plan-file.ts', [181]],
    ['src/commands/entries/update.ts', [80]],
    ['src/lib/browser-auth.ts', [105, 106]],
  ] as const) {
    test(`catches the dead guard ${path} carried on main at 661c001`, async () => {
      expect(await lines(await git(['show', `661c001:${path}`], ROOT), path)).toEqual([...expected]);
    });
  }
});
