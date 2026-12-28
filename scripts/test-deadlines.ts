import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TEST_TIMEOUT_MS } from '../test/timeouts.js';
import { parseAmount } from '../src/utils/parse.js';
import { spawn } from './git.js';

// Runs a test command and fails when it fails or when any test took longer
// than TEST_TIMEOUT_MS. bun checks a deadline only when the event loop turns, so
// a test that blocks it past the limit (a cold typed ESLint, a whole-tree scan)
// still passes when it ends in time to beat the timer, and becomes the next
// flake (#498). The `cpu-limited` CI job wraps this in a CPU quota; to
// reproduce it on Linux:
// `systemd-run --user --scope -p CPUQuota=100% bun scripts/test-deadlines.ts bun run test:rules`.
//
// Usage: bun scripts/test-deadlines.ts <test command...>

const MS_PER_SECOND = 1000;
const SLOWEST_SHOWN = 5;
const FAILURE_TAIL_LINES = 60;

interface TestTime {
  name: string;
  ms: number;
}

/** Every test of bun's JUnit report, slowest first. */
function testTimes(xml: string): TestTime[] {
  const times = [...xml.matchAll(/<testcase name="([^"]*)"[^>]*? time="([^"]*)" file="([^"]*)"/g)].map(([, name, time, file]) => {
    // bun writes a test under a microsecond as "0.".
    const seconds = time === undefined ? undefined : parseAmount(time.replace(/\.$/, ''));
    if (seconds === undefined) throw new Error(`cannot read the time "${time}" of ${file} > ${name}`);
    return { name: `${file} > ${name}`, ms: Math.round(seconds * MS_PER_SECOND) };
  });
  return times.sort((a, b) => b.ms - a.ms);
}

async function main(): Promise<void> {
  const command = process.argv.slice(2);
  if (command.length === 0) throw new Error('usage: bun scripts/test-deadlines.ts <test command...>');
  const dir = mkdtempSync(join(tmpdir(), 'mdcli-test-deadlines-'));
  try {
    const report = join(dir, 'report.xml');
    const result = await spawn([...command, '--reporter=junit', `--reporter-outfile=${report}`]);
    if (result.exitCode !== 0) {
      const output = `${result.stdout.toString()}${result.stderr.toString()}`.trimEnd().split('\n');
      const failed = output.filter((line) => line.startsWith('(fail)'));
      console.error([...output.slice(-FAILURE_TAIL_LINES), ...failed].join('\n'));
      throw new Error(`${command.join(' ')} exited ${result.exitCode}`);
    }
    const times = testTimes(readFileSync(report, 'utf8'));
    if (times.length === 0) throw new Error('the JUnit report has no test; the check would pass for free');
    console.log(`${times.length} tests, slowest first:`);
    for (const { name, ms } of times.slice(0, SLOWEST_SHOWN)) console.log(`  ${ms} ms  ${name}`);
    const late = times.filter(({ ms }) => ms > TEST_TIMEOUT_MS);
    if (late.length > 0) {
      throw new Error(`past the ${TEST_TIMEOUT_MS} ms deadline:\n${late.map(({ name, ms }) => `  ${ms} ms  ${name}`).join('\n')}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

try {
  await main();
} catch (error) {
  console.error(`test-deadlines: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
