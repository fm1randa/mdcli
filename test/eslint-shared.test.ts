import { describe, expect, test } from 'bun:test';
import { restoreFromDisk, sharedEslint } from './eslint-shared.js';

const eslint = sharedEslint();

// A snippet whose verdict depends on the types of src/types/index.ts: while
// EntryId resolves, assigning `ref` is clean; once that file's types are gone,
// `ref` is an error type and no-unsafe-assignment fires on line 3.
const PROBE = "import type { EntryId } from '../types/index.js';\ndeclare const ref: EntryId;\nexport const v = ref;\n";

async function probe(): Promise<string[]> {
  const [result] = await eslint.lintText(PROBE, { filePath: 'src/lib/normalize.ts' });
  return result.messages.map((m) => `${m.ruleId}:${m.line}`);
}

describe('the shared ESLint of the rule tests', () => {
  test('lints a file a test changed back to its text on disk, so the next file sees the real types', async () => {
    expect(await probe()).toEqual([]);
    await eslint.lintText("export * from './api.js';\n", { filePath: 'src/types/index.ts' });
    // Positive control: the changed text leaks into the types other files see.
    expect(await probe()).toEqual(['@typescript-eslint/no-unsafe-assignment:3']);
    await restoreFromDisk();
    expect(await probe()).toEqual([]);
  });
});
