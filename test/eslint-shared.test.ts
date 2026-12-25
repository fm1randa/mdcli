import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { restoreFromDisk, warmEslint } from './eslint-shared.js';
import { run, type RunResult } from './run.js';

const eslint = await warmEslint();
const ROOT = join(import.meta.dir, '..');

// A snippet whose verdict depends on the types of src/types/index.ts: while
// EntryId resolves, assigning `ref` is clean; once that file's types are gone,
// `ref` is an error type and no-unsafe-assignment fires on line 3.
const PROBE = "import type { EntryId } from '../types/index.js';\ndeclare const ref: EntryId;\nexport const v = ref;\n";

async function probe(): Promise<string[]> {
  const [result] = await eslint.lintText(PROBE, { filePath: 'src/lib/normalize.ts' });
  return result.messages.map((m) => `${m.ruleId}:${m.line}`);
}

/** A child `bun test` of the probes without isolation, as `bun run test:rules` runs the rule tests. */
async function bunTestShared(...files: string[]): Promise<RunResult & { output: string }> {
  const { BUN_TEST_WORKER_ID: _worker, ...env } = process.env;
  const result = await run([process.execPath, 'test', '--no-isolate', ...files], { cwd: ROOT, env });
  return { ...result, output: `${result.stdout}\n${result.stderr}` };
}

describe('the shared ESLint of the rule tests', () => {
  test('puts a file a test changed back to its text on disk, so the next file sees the real types', async () => {
    expect(await probe()).toEqual([]);
    await eslint.lintText("export * from './api.js';\n", { filePath: 'src/types/index.ts' });
    // Positive control: the changed text leaks into the types other files see.
    expect(await probe()).toEqual(['@typescript-eslint/no-unsafe-assignment:3']);
    await restoreFromDisk();
    expect(await probe()).toEqual([]);
  });

  // test/ and scripts/ live in the other program, the project service's.
  test('puts back a changed test/ file too, so the next file sees the real types', async () => {
    const floating = async (): Promise<string[]> => {
      const [result] = await eslint.lintText("import { waitFor } from './timeouts.js';\nwaitFor(() => null);\n", { filePath: 'test/helpers.ts' });
      return result.messages.map((m) => `${m.ruleId}:${m.line}`);
    };
    const real = ['@typescript-eslint/no-floating-promises:2'];
    expect(await floating()).toEqual(real);
    await eslint.lintText('export const waitFor = (probe: () => null): null => probe();\n', { filePath: 'test/timeouts.ts' });
    expect(await floating()).toEqual([]);
    await restoreFromDisk();
    expect(await floating()).toEqual(real);
  });

  // #413: the tests above restore by hand. These run two files in one worker without isolation, as
  // test:rules does, and the second file sees what the first file's sharedEslint() left it.
  test('restores in the afterAll it registers, so a later file starts with nothing changed', async () => {
    const result = await bunTestShared('./test/probes/eslint-shared-dirty.ts', './test/probes/eslint-shared-clean.ts');
    expect(result.exitCode, result.output).toBe(0);
    expect(result.output).toContain(' 2 pass\n 0 fail\n');
  });

  test('gives every file the suite deadline, which a run without isolation sets only for its first file (#379)', async () => {
    const result = await bunTestShared('./test/probes/isolate-first.ts', './test/probes/eslint-shared-deadline.ts');
    expect(result.exitCode, result.output).toBe(0);
    expect(result.output).toContain(' 2 pass\n 0 fail\n');
  });

  test('is the ESLint of every rule test file, called once at the top of each', () => {
    const files = readdirSync(import.meta.dir).filter((name) => /^eslint-.*\.test\.ts$/.test(name));
    const unshared = files.filter((name) => {
      const text = readFileSync(join(import.meta.dir, name), 'utf8');
      return !/^const eslint = await warmEslint\(\);$/m.test(text) || /new ESLint\(/.test(text);
    });
    expect(files.length).toBeGreaterThan(1);
    expect(unshared).toEqual([]);
  });
});
