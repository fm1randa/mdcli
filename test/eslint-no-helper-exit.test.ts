import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import local from '../eslint-rules/index.js';
import { git } from '../scripts/git.js';
import { warmEslint } from './eslint-shared.js';

const eslint = await warmEslint();
const ROOT = join(import.meta.dir, '..');
const RULE = 'local/no-helper-exit';
const COMMAND = 'src/commands/rules-update.ts';

async function lines(code: string, filePath = COMMAND): Promise<number[]> {
  const [result] = await eslint.lintText(`${code}\n`, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId === RULE ? [m.line] : []));
}

const IMPORT = "import { action, exitWithError } from '../utils/action.js';\n";

const REFUSED: Record<string, [code: string, lines: number[]]> = {
  'a helper declaration': [`${IMPORT}export function parse(): never { exitWithError('x'); }`, [2]],
  'a helper arrow': [`${IMPORT}export const parse = (): never => exitWithError('x');`, [2]],
  'a function expression': [`${IMPORT}export const parse = function (): never { exitWithError('x'); };`, [2]],
  'module code': [`${IMPORT}exitWithError('x');`, [2]],
  'an aliased import': ["import { exitWithError as fail } from '../utils/action.js';\nexport function parse(): never { fail('x'); }", [2]],
  'a string-named import': ["import { 'exitWithError' as fail } from '../utils/action.js';\nexport function parse(): never { fail('x'); }", [2]],
  'an import path without extension': ["import { exitWithError } from '../utils/action';\nexport function parse(): never { exitWithError('x'); }", [2]],
  'a value handed on by a command': [`${IMPORT}export function xAction(run: (f: unknown) => void): void { run(exitWithError); }`, [2]],
  'a local export': [`${IMPORT}export { exitWithError };`, [2]],
  'a callback passed to another function': [`${IMPORT}export const all = [1].map(() => exitWithError('x'));`, [2]],
  'a namespace import': ["import * as exits from '../utils/action.js';\nexport function xAction(): void { exits.exitWithError('x'); }", [1]],
  'a re-export': ["export { exitWithError as fail } from '../utils/action.js';", [1]],
  'the function passed to another action(...)': ["import { exitWithError } from '../utils/action.js';\nconst action = (run: () => void): (() => void) => run;\nexport const run = action(() => exitWithError('x'));", [3]],
  'the function passed to an action(...) of another module': ["import { exitWithError } from '../utils/action.js';\nimport { action } from './other.js';\nexport const run = action(() => exitWithError('x'));", [3]],
  'the function passed to another export called action': ["import { exitWithError, flushStdout as action } from '../utils/action.js';\nexport const run = action(() => exitWithError('x'));", [2]],
  'exitAfterFlush in a helper': ["import { exitAfterFlush } from '../utils/action.js';\nexport async function confirm(): Promise<void> { await exitAfterFlush(0); }", [2]],
  'an aliased exitAfterFlush': ["import { exitAfterFlush as leave } from '../utils/action.js';\nexport const confirm = (): Promise<never> => leave(0);", [2]],
  'a re-export of exitAfterFlush': ["export { exitAfterFlush } from '../utils/action.js';", [1]],
  'an export the rule does not know': ["import { exitNow } from '../utils/action.js';\nexport function stop(): void { exitNow(); }", [2]],
  'export *': ["export * from '../utils/action.js';", [1]],
};

const ACCEPTED: Record<string, string> = {
  'an *Action declaration': `${IMPORT}export function listAction(): void { exitWithError('x'); }`,
  'an *Action arrow': `${IMPORT}export const listAction = (): void => exitWithError('x');`,
  'a callback inside an *Action': `${IMPORT}export function listAction(): void { [1].forEach(() => exitWithError('x')); }`,
  'the function passed to action(...)': `${IMPORT}export const run = action(() => exitWithError('x'));`,
  'the function passed to action(...) under an alias': "import { action as command, exitWithError } from '../utils/action.js';\nexport const run = command(() => exitWithError('x'));",
  'exitAfterFlush in an *Action': "import { exitAfterFlush } from '../utils/action.js';\nexport async function deleteAction(): Promise<void> { await exitAfterFlush(0); }",
  'a helper that throws': "import { t } from '../lib/i18n/index.js';\nexport function parse(): never { throw new Error(t('errorInvalidRuleId')); }",
  'another export of the module': "import { flushStdout } from '../utils/action.js';\nexport { action } from '../utils/action.js';\nexport function drain(): Promise<void> { return flushStdout(); }",
  'the same name from another module': "import { exitWithError } from '../lib/other.js';\nexport function parse(): void { exitWithError('x'); }",
};

describe('local/no-helper-exit', () => {
  test('fails on the helper rules-update.ts carried when JAR-038 was filed, not on its command', async () => {
    const before = await git(['show', `e5903d8:${COMMAND}`], ROOT);
    expect(await lines(before)).toEqual([34, 35, 38]);
  });

  for (const [name, [code, expected]] of Object.entries(REFUSED)) {
    test(`refuses ${name}`, async () => {
      expect(await lines(code)).toEqual(expected);
    });
  }

  for (const [name, code] of Object.entries(ACCEPTED)) {
    test(`accepts ${name}`, async () => {
      expect(await lines(code)).toEqual([]);
    });
  }

  test('is off only on the files whose helpers still exit, so the backlog only shrinks', async () => {
    const linter = new Linter();
    const files = (await git(['ls-files', 'src/commands/*.ts'], ROOT)).trim().split('\n');
    const off: string[] = [];
    const failing: string[] = [];
    for (const file of files) {
      const config = await eslint.calculateConfigForFile(join(ROOT, file));
      if (config?.rules?.[RULE] === undefined) off.push(file);
      const messages = linter.verify(await Bun.file(join(ROOT, file)).text(), [{
        files: ['**/*.ts'],
        plugins: { local },
        languageOptions: { parser: tseslint.parser },
        rules: { [RULE]: 'error' },
      }], { filename: file });
      if (messages.some((message) => message.ruleId === RULE)) failing.push(file);
    }
    expect(failing).toContain('src/commands/period-options.ts');
    expect(off).toEqual(failing);
  });
});
