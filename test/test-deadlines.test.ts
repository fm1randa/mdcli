import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run, type RunResult } from './run.js';

const ROOT = join(import.meta.dir, '..');
const SCRIPT = join(ROOT, 'scripts', 'test-deadlines.ts');

function check(...command: string[]): Promise<RunResult> {
  return run([process.execPath, SCRIPT, ...command], { cwd: ROOT });
}

/** Runs the check over a command that writes `cases` as bun's JUnit report and exits with `code`. */
async function checkReport(cases: string, code = 0): Promise<RunResult> {
  const dir = mkdtempSync(join(tmpdir(), 'mdcli-deadlines-test-'));
  try {
    const runner = join(dir, 'runner.ts');
    writeFileSync(
      runner,
      `const file = process.argv.find((arg) => arg.startsWith('--reporter-outfile='))!.split('=')[1];
await Bun.write(file, ${JSON.stringify(`<testsuites>${cases}</testsuites>`)});
console.log('(fail) from the runner');
process.exit(${code});
`
    );
    return await check(process.execPath, runner);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const testcase = (name: string, seconds: string): string =>
  `<testcase name="${name}" classname="suite" time="${seconds}" file="test/a.test.ts" line="3" assertions="1" />`;

test('reads the report bun writes and passes tests inside the deadline', async () => {
  const result = await check(process.execPath, 'test', './test/probes/isolate-first.ts');
  expect(result.stderr).toBe('');
  expect(result.stdout).toContain('1 tests, slowest first:');
  expect(result.stdout).toContain('test/probes/isolate-first.ts > runs first');
  expect(result.exitCode).toBe(0);
});

test('fails a green run in which a test blocked past the deadline, and names only that test (#498)', async () => {
  // The cold typed ESLint of test/eslint-usage-settings.test.ts under one CPU: bun reported it as a pass.
  const result = await checkReport(testcase('cold start', '22.170331') + testcase('on the limit', '20') + testcase('instant', '0.'));
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain('past the 20000 ms deadline:\n  22170 ms  test/a.test.ts > cold start\n');
  expect(result.stderr).not.toContain('on the limit');
});

test('fails when the command fails or its report has no test', async () => {
  const failed = await checkReport(testcase('fast', '0.1'), 3);
  expect(failed.exitCode).toBe(1);
  expect(failed.stderr).toContain('(fail) from the runner');
  expect(failed.stderr).toContain('exited 3');

  const empty = await checkReport('');
  expect(empty.exitCode).toBe(1);
  expect(empty.stderr).toContain('the JUnit report has no test');
});
