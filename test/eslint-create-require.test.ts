import { describe, expect, test } from 'bun:test';
import { git } from '../scripts/git.js';
import { warmEslint } from './eslint-shared.js';

const ROOT = `${import.meta.dir}/..`;
const eslint = await warmEslint();

async function hits(code: string, filePath: string): Promise<number[]> {
  const [result] = await eslint.lintText(code, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId === 'no-restricted-imports' ? [m.line] : []));
}

// main before #441: each lazy loader built its own createRequire and cast what
// it returned, outside the one loader that narrows it (JAR-031).
const BEFORE = '1aac685^';
const COPIES: Record<string, number[]> = {
  'src/utils/table.ts': [1],
  'src/lib/i18n/index.ts': [1],
};

describe('createRequire outside src/lib/require-module.ts', () => {
  for (const [path, lines] of Object.entries(COPIES)) {
    test(`fails lint on the copy ${path} carried at ${BEFORE}`, async () => {
      expect(await hits(await git(['show', `${BEFORE}:${path}`], ROOT), path)).toEqual(lines);
    });
  }

  test('fails each form of import and re-export of node:module, in src, src/lib and bin', async () => {
    const forms = [
      "import { createRequire } from 'node:module';",
      "import { createRequire as req } from 'node:module';",
      "import * as nodeModule from 'node:module';",
      "import nodeModule from 'node:module';",
      "import { createRequire } from 'module';",
      "export { createRequire } from 'node:module';",
      "export * from 'module';",
      "import 'node:module';",
    ].join('\n');
    expect(await hits(forms, 'src/utils/table.ts')).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(await hits(forms, 'src/lib/i18n/index.ts')).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(await hits(forms, 'bin/cli.ts')).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  test('keeps the src/lib exit rule beside it, and passes a type-only import', async () => {
    const code = [
      "import type { Module } from 'node:module';",
      "import { exitWithError } from '../utils/action.js';",
    ].join('\n');
    expect(await hits(code, 'src/lib/reference.ts')).toEqual([2]);
  });

  test('passes the owner, which still may not exit', async () => {
    const owner = await git(['show', 'HEAD:src/lib/require-module.ts'], ROOT);
    expect(owner).toContain("from 'node:module'");
    expect(await hits(owner, 'src/lib/require-module.ts')).toEqual([]);
    const exit = "import { exitWithError } from '../utils/action.js';";
    expect(await hits(exit, 'src/lib/require-module.ts')).toEqual([1]);
  });
});
