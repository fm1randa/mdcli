import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { git } from '../scripts/git.js';
import { sharedEslint } from './eslint-shared.js';

const eslint = sharedEslint();

async function localRules(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(`${code}\n`, { filePath });
  const fatal = result.messages.find((message) => message.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((message) => (message.ruleId?.startsWith('local/') ? [message.ruleId] : []));
}

const RULE = 'local/no-loose-deadline';
const ROOT = join(import.meta.dir, '..');

// main at 5de2c05 waited in src/ through handwritten numbers: 60000 passed to
// waitForSelector's `timeout` and setTimeout(resolve, 2000) (JAR-017), with
// their neighbors in the same files.
const BEFORE = '5de2c05';
const COPIES: Record<string, number[]> = {
  'src/lib/browser-auth.ts': [106, 127, 219, 231, 254, 259],
  'src/lib/browser-session/index.ts': [60, 107, 120],
  'src/lib/captcha.ts': [15],
  'src/lib/self-update.ts': [21, 22, 161, 185],
  'src/commands/sync/run.ts': [15],
  'src/utils/action.ts': [6, 30],
};

async function hits(code: string, filePath: string): Promise<number[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.flatMap((message) => (message.ruleId === RULE ? [message.line] : []));
}

async function messages(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(`${code}\n`, { filePath });
  return result.messages.flatMap((message) => (message.ruleId === RULE ? [message.message] : []));
}

describe('local/no-loose-deadline', () => {
  test('fires on the self-update sleep', async () => {
    expect(await localRules('await Bun.sleep(100);', 'test/self-update.test.ts')).toEqual([RULE]);
  });

  test('fires on Bun.sleep reached through a global object', async () => {
    expect(await localRules('await globalThis.Bun.sleep(100);', 'test/self-update.test.ts')).toEqual([RULE]);
    expect(await localRules('await global.Bun.sleep(100);', 'test/self-update.test.ts')).toEqual([RULE]);
    expect(await localRules('await self.Bun.sleep(100);', 'test/self-update.test.ts')).toEqual([RULE]);
    expect(await localRules('await window.Bun.sleep(100);', 'test/self-update.test.ts')).toEqual([RULE]);
  });

  test('fires on Bun.sleep read by a computed static key', async () => {
    expect(await localRules('await Bun["sleep"](100);', 'test/self-update.test.ts')).toEqual([RULE]);
    expect(await localRules('await Bun[`sleep`](100);', 'test/self-update.test.ts')).toEqual([RULE]);
    expect(await localRules('await globalThis["Bun"].sleep(100);', 'test/self-update.test.ts')).toEqual([RULE]);
    expect(await localRules('await globalThis["Bun"]["sleep"](100);', 'test/self-update.test.ts')).toEqual([RULE]);
    expect(await localRules('chromium.launch({ ["timeout"]: 10_000 });', 'test/browser-helpers.ts')).toEqual([RULE]);
    expect(await localRules('export const deadline = Date["now"]() + 10_000;', 'test/helpers.ts')).toEqual([RULE]);
  });

  test('fires on the helpers deadline the before fixture keeps', async () => {
    expect(await localRules('stepTimeoutMs = 10_000;', 'test/helpers.ts')).toEqual([RULE]);
    expect(await localRules('await Bun.sleep(20);', 'test/helpers.ts')).toEqual([RULE]);
    expect(await localRules('const pause = 100;\nawait Bun.sleep(pause);', 'test/self-update.test.ts')).toEqual([RULE]);
    expect(await localRules('export const deadline = Date.now() + 10_000;', 'test/helpers.ts')).toEqual([RULE]);
    expect(await localRules('export const deadline = performance.now() + 10_000;', 'test/helpers.ts')).toEqual([RULE]);
    expect(await localRules('chromium.launch({ timeout: 10_000 });', 'test/browser-helpers.ts')).toEqual([RULE]);
  });

  test('allows an import, a parameter, setTimeout, a second binding, and arithmetic', async () => {
    expect(await localRules("import { QUIET_WINDOW_MS } from './timeouts.js';\nawait Bun.sleep(QUIET_WINDOW_MS);", 'test/self-update.test.ts')).toEqual([]);
    expect(await localRules("import { QUIET_WINDOW_MS } from './timeouts.js';\nawait globalThis.Bun.sleep(QUIET_WINDOW_MS);", 'test/self-update.test.ts')).toEqual([]);
    expect(await localRules('function slow(ms: number) { return Bun.sleep(ms); }', 'test/entries-card-concurrency.test.ts')).toEqual([]);
    expect(await localRules('setTimeout(resolve, 50);', 'test/api-refresh.test.ts')).toEqual([]);
    expect(await localRules('setTimeout(r, 0);', 'test/concurrency.test.ts')).toEqual([]);
    expect(await localRules('const DELAY_MS = 80;\nsetTimeout(() => {}, DELAY_MS);', 'test/expect-matcher-runtime.test.ts')).toEqual([]);
    expect(await localRules('const pause = 100;\nconst wait = pause;\nawait Bun.sleep(wait);', 'test/self-update.test.ts')).toEqual([]);
    expect(await localRules('await Bun.sleep(50 + 50);', 'test/self-update.test.ts')).toEqual([]);
    expect(
      await localRules("import { BROWSER_LAUNCH_TIMEOUT_MS } from './timeouts.js';\nchromium.launch({ timeout: BROWSER_LAUNCH_TIMEOUT_MS });", 'test/browser-helpers.ts'),
    ).toEqual([]);
  });

  test('is off in the owners and in scripts/', async () => {
    expect(await localRules('await Bun.sleep(100);', 'test/timeouts.ts')).toEqual([]);
    expect(await localRules('setTimeout(resolve, 2000);', 'src/lib/timeouts.ts')).toEqual([]);
    expect(await localRules('export const OTP_RETRY_DELAY_MS = 2000;\nexport const OTP_INPUT_TIMEOUT_MS = 60000;', 'src/lib/timeouts.ts')).toEqual([]);
    expect(await localRules('await Bun.sleep(100);', 'scripts/risk.ts')).toEqual([]);
  });

  test('fires in src/ and names the owner of each area', async () => {
    expect(await localRules('await Bun.sleep(100);', 'src/lib/api.ts')).toEqual([RULE]);
    expect(await messages('await Bun.sleep(100);', 'src/lib/api.ts')).toEqual([
      'Use a duration from src/lib/timeouts.ts instead of a handwritten number.',
    ]);
    expect(await messages('await Bun.sleep(100);', 'test/helpers.ts')).toEqual([
      'Use a duration from test/timeouts.ts (waitFor, POLL_DEADLINE_MS, QUIET_WINDOW_MS) instead of a handwritten number.',
    ]);
  });

  test('fires on a number passed to a timeout or deadline parameter of a function in the same file', async () => {
    const declared = 'async function wait(page: unknown, selector: string, timeout = 30000) {}\n';
    expect(await localRules(`${declared}await wait(page, '#otp', 60000);`, 'src/lib/browser-auth.ts')).toEqual([RULE, RULE]);
    expect(await localRules('function wait(timeoutMs: number) {}\nwait(60000);', 'src/lib/browser-auth.ts')).toEqual([RULE]);
    expect(await localRules('const wait = (deadline: number) => deadline;\nwait(60000);', 'src/lib/browser-auth.ts')).toEqual([RULE]);
    expect(await localRules('const wait = function (stepTimeout: number) { return stepTimeout; };\nwait(60000);', 'src/lib/browser-auth.ts')).toEqual([RULE]);
    expect(await localRules('const wait = ((timeout: number) => timeout) satisfies (t: number) => number;\nwait(60000);', 'src/lib/browser-auth.ts')).toEqual([RULE]);
    expect(await localRules('const limit = 60000;\nfunction wait(timeout: number) {}\nwait(limit);', 'src/lib/browser-auth.ts')).toEqual([RULE]);
    expect(await localRules('function step(stepTimeoutMs: number) {}\nstep(10_000);', 'test/helpers.ts')).toEqual([RULE]);
  });

  test('allows a named duration, another parameter, and a callee it cannot see', async () => {
    expect(await localRules("import { OTP_INPUT_TIMEOUT_MS } from './timeouts.js';\nfunction wait(timeout: number) {}\nwait(OTP_INPUT_TIMEOUT_MS);", 'src/lib/browser-auth.ts')).toEqual([]);
    expect(await localRules('function retry(maxRetries: number) {}\nretry(3);', 'src/lib/browser-auth.ts')).toEqual([]);
    expect(await localRules('function wait(...timeouts: number[]) {}\nwait(60000);', 'src/lib/browser-auth.ts')).toEqual([]);
    expect(await localRules('function wait({ timeout }: { timeout: number }) {}\nwait(60000);', 'src/lib/browser-auth.ts')).toEqual([]);
    expect(await localRules('const limits = [60000];\nlimits.at(0);', 'src/lib/browser-auth.ts')).toEqual([]);
    expect(await localRules("import { wait } from './elsewhere.js';\nwait(60000);", 'src/lib/browser-auth.ts')).toEqual([]);
    expect(await localRules('const wait = 5;\nString(wait);', 'src/lib/browser-auth.ts')).toEqual([]);
  });

  test('fires on a timer delay in src/ only', async () => {
    expect(await localRules('setTimeout(resolve, 2000);', 'src/lib/browser-auth.ts')).toEqual([RULE]);
    expect(await localRules('setInterval(tick, 500);', 'src/lib/browser-auth.ts')).toEqual([RULE]);
    expect(await localRules('globalThis.setTimeout(resolve, 2000);', 'src/lib/browser-auth.ts')).toEqual([RULE]);
    expect(await localRules('globalThis["setTimeout"](resolve, 2000);', 'src/lib/browser-auth.ts')).toEqual([RULE]);
    expect(await localRules('const pause = 2000;\nsetTimeout(resolve, pause);', 'src/lib/browser-auth.ts')).toEqual([RULE]);
    expect(await localRules('setTimeout(resolve, 2000);', 'test/api-refresh.test.ts')).toEqual([]);
  });

  test('allows a named, computed or missing timer delay in src/', async () => {
    expect(await localRules("import { OTP_RETRY_DELAY_MS } from './timeouts.js';\nsetTimeout(resolve, OTP_RETRY_DELAY_MS);", 'src/lib/browser-auth.ts')).toEqual([]);
    expect(await localRules('function sleep(ms: number) { return setTimeout(resolve, ms); }', 'src/commands/sync/run.ts')).toEqual([]);
    expect(await localRules('setTimeout(resolve);', 'src/lib/browser-auth.ts')).toEqual([]);
    expect(await localRules('other.setTimeout(resolve, 2000);', 'src/lib/browser-auth.ts')).toEqual([]);
    expect(await localRules('clearTimeout(2000);', 'src/lib/browser-auth.ts')).toEqual([]);
  });

  test(`catches every wait main carried in src/ at ${BEFORE}, and the branch carries none`, async () => {
    for (const [file, lines] of Object.entries(COPIES)) {
      expect(await hits(await git(['show', `${BEFORE}:${file}`], ROOT), file)).toEqual(lines);
      expect(await hits(readFileSync(join(ROOT, file), 'utf8'), file)).toEqual([]);
    }
  });
});
