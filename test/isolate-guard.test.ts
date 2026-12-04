import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { run, type RunResult } from './run.js';

const ROOT = join(import.meta.dir, '..');
const FIRST = './test/probes/isolate-first.ts';
const GUARDED = './test/probes/isolate-guarded.ts';
const REFUSAL = 'test/probes/isolate-guarded.ts runs without its own test/setup.ts preload (it ran for test/probes/isolate-first.ts)';

/** A child `bun test` of the probes, outside this worker, as a user types it. */
async function bunTest(...args: string[]): Promise<RunResult & { output: string }> {
  const { BUN_TEST_WORKER_ID: _worker, ...env } = process.env;
  const result = await run([process.execPath, 'test', ...args], { cwd: ROOT, env });
  return { ...result, output: `${result.stdout}\n${result.stderr}` };
}

// #391 runs the browser phase with --isolate because a serial run keeps the
// preload's 20 s only for its first file; `bun test test/browser-` typed
// directly brought the 5 s back without a word (#399).
describe('a file whose hooks need the suite deadline', () => {
  test('refuses to run in a serial bun test without --isolate, naming the fix', async () => {
    const result = await bunTest(FIRST, GUARDED);
    // Passing here means this Bun reran the preload for the second file: the
    // #391 premise no longer holds, and --isolate and this guard can go.
    expect(result.exitCode, `Bun ${Bun.version} ran both probes:\n${result.output}`).toBe(1);
    expect(result.output).toContain(REFUSAL);
    expect(result.output).toContain('pass --isolate to bun test');
    expect(result.output).toContain(' 1 pass\n 1 fail\n');
  });

  test('runs with --isolate, as bun run test:browser passes it, and alone', async () => {
    const isolated = await bunTest('--isolate', FIRST, GUARDED);
    expect(isolated.exitCode, isolated.output).toBe(0);
    expect(isolated.output).toContain(' 2 pass\n 0 fail\n');
    const alone = await bunTest(GUARDED);
    expect(alone.exitCode, alone.output).toBe(0);
  });
});
