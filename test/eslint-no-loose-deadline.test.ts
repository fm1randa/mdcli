import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { git } from '../scripts/git.js';
import { warmEslint } from './eslint-shared.js';

const eslint = await warmEslint();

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
// their neighbors in the same files. Since JAR-030 the rule also sees the
// `start + timeoutSeconds * 1000` deadline of sync/run.ts (line 180).
const BEFORE = '5de2c05';
const COPIES: Record<string, number[]> = {
  'src/lib/browser-auth.ts': [106, 127, 219, 231, 254, 259],
  'src/lib/browser-session/index.ts': [60, 107, 120],
  'src/lib/captcha.ts': [15],
  'src/lib/self-update.ts': [21, 22, 161, 185],
  'src/commands/sync/run.ts': [15, 180],
  'src/utils/action.ts': [6, 30],
};

// main at a728582 still waited in src/ through the forms the rule did not see
// (JAR-029, JAR-030): AbortSignal.timeout(10000), setTimeout(resolve, 250 *
// attempt) and a deadline of `start + timeoutSeconds * 1000`.
const LATER = 'a728582';
const LATER_COPIES: Record<string, number[]> = {
  'src/lib/browser-session/jwt.ts': [9],
  'src/lib/browser-session/profile-copy.ts': [71],
  'src/commands/sync/run.ts': [179],
  'src/lib/self-update.ts': [],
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

  test('fires on AbortSignal.timeout and waitForTimeout', async () => {
    expect(await localRules('fetch(url, { signal: AbortSignal.timeout(10000) });', 'src/lib/browser-session/jwt.ts')).toEqual([RULE]);
    expect(await localRules('AbortSignal["timeout"](10000);', 'src/lib/browser-session/jwt.ts')).toEqual([RULE]);
    expect(await localRules('globalThis.AbortSignal.timeout(10000);', 'src/lib/browser-session/jwt.ts')).toEqual([RULE]);
    expect(await localRules('const limit = 10000;\nAbortSignal.timeout(limit);', 'src/lib/browser-session/jwt.ts')).toEqual([RULE]);
    expect(await localRules('AbortSignal.timeout(10000);', 'test/helpers.ts')).toEqual([RULE]);
    expect(await localRules('await page.waitForTimeout(500);', 'test/browser-helpers.ts')).toEqual([RULE]);
    expect(await localRules('await page["waitForTimeout"](500);', 'src/lib/browser-auth.ts')).toEqual([RULE]);
    expect(await localRules('await waitForTimeout(500);', 'src/lib/browser-auth.ts')).toEqual([RULE]);
  });

  test('allows a named AbortSignal.timeout or waitForTimeout, and another timeout method', async () => {
    expect(await localRules("import { PUBLIC_API_KEY_TIMEOUT_MS } from '../timeouts.js';\nAbortSignal.timeout(PUBLIC_API_KEY_TIMEOUT_MS);", 'src/lib/browser-session/jwt.ts')).toEqual([]);
    expect(await localRules("import { POLL_MS } from './timeouts.js';\nawait page.waitForTimeout(POLL_MS);", 'test/browser-helpers.ts')).toEqual([]);
    expect(await localRules('other.timeout(10000);', 'src/lib/browser-session/jwt.ts')).toEqual([]);
    expect(await localRules('AbortSignal.any([signal]);', 'src/lib/browser-session/jwt.ts')).toEqual([]);
    expect(await localRules('await page.waitForSelector(selector);', 'src/lib/browser-auth.ts')).toEqual([]);
  });

  test('fires on a property named like a timeout or deadline', async () => {
    expect(await localRules('run({ timeoutMs: 10_000 });', 'test/helpers.ts')).toEqual([RULE]);
    expect(await localRules('run({ stepTimeout: 10_000 });', 'src/lib/browser-auth.ts')).toEqual([RULE]);
    expect(await localRules('run({ deadlineMs: 10_000 });', 'src/lib/browser-auth.ts')).toEqual([RULE]);
    expect(await localRules('run({ ["navigationTimeout"]: 10_000 });', 'src/lib/browser-auth.ts')).toEqual([RULE]);
    expect(await localRules('options.timeoutMs = 10_000;', 'src/lib/browser-auth.ts')).toEqual([RULE]);
    expect(await localRules('options["deadlineMs"] = 10_000;', 'src/lib/browser-auth.ts')).toEqual([RULE]);
  });

  test('allows another property, and a timeout property set from a name', async () => {
    expect(await localRules('run({ retries: 3 });', 'src/lib/browser-auth.ts')).toEqual([]);
    expect(await localRules('options.retries = 3;', 'src/lib/browser-auth.ts')).toEqual([]);
    expect(await localRules("import { STEP_TIMEOUT_MS } from './timeouts.js';\nrun({ timeoutMs: STEP_TIMEOUT_MS });", 'test/helpers.ts')).toEqual([]);
    expect(await localRules('run({ [key]: 10_000 });', 'src/lib/browser-auth.ts')).toEqual([]);
  });

  test('fires on arithmetic with a number in it, once per duration', async () => {
    expect(await localRules('setTimeout(resolve, 250 * attempt);', 'src/lib/browser-session/profile-copy.ts')).toEqual([RULE]);
    expect(await localRules('await Bun.sleep(50 + 50);', 'test/self-update.test.ts')).toEqual([RULE]);
    expect(await localRules('const pause = 50 + 50;\nawait Bun.sleep(pause);', 'test/self-update.test.ts')).toEqual([RULE]);
    expect(await localRules('const deadline = start + timeoutSeconds * 1000;', 'src/commands/sync/run.ts')).toEqual([RULE]);
    expect(await localRules('const timeoutMs = 24 * 60 * 60 * 1000;', 'src/lib/self-update.ts')).toEqual([RULE]);
    expect(await localRules('run({ timeout: (2 ** 3) satisfies number });', 'src/lib/browser-auth.ts')).toEqual([RULE]);
    expect(await localRules('export const deadline = 10_000 + Date.now();', 'test/helpers.ts')).toEqual([RULE]);
    expect(await localRules('export const deadline = Date.now() + 2 * 5_000;', 'test/helpers.ts')).toEqual([RULE]);
  });

  test('allows arithmetic over names only, and a comparison', async () => {
    expect(await localRules("import { STEP_MS } from '../timeouts.js';\nsetTimeout(resolve, STEP_MS * attempt);", 'src/lib/browser-session/profile-copy.ts')).toEqual([]);
    expect(await localRules("import { MS_PER_SECOND } from '../../lib/timeouts.js';\nconst deadline = start + timeoutSeconds * MS_PER_SECOND;", 'src/commands/sync/run.ts')).toEqual([]);
    expect(await localRules('const timeoutMs = a > 5 ? a : b;', 'src/lib/browser-auth.ts')).toEqual([]);
    expect(await localRules("const timeoutLabel = 'x' + name;", 'src/lib/browser-auth.ts')).toEqual([]);
  });

  for (const [file, lines] of Object.entries(LATER_COPIES)) {
    test(`catches the waits main still carried at ${LATER} in ${file}, and the branch carries none`, async () => {
      expect(await hits(await git(['show', `${LATER}:${file}`], ROOT), file)).toEqual(lines);
      expect(await hits(readFileSync(join(ROOT, file), 'utf8'), file)).toEqual([]);
    });
  }

  for (const [file, lines] of Object.entries(COPIES)) {
    test(`catches every wait main carried at ${BEFORE} in ${file}, and the branch carries none`, async () => {
      expect(await hits(await git(['show', `${BEFORE}:${file}`], ROOT), file)).toEqual(lines);
      expect(await hits(readFileSync(join(ROOT, file), 'utf8'), file)).toEqual([]);
    });
  }
});
