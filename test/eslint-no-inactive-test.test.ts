import { describe, expect, test } from 'bun:test';
import { exceptedFiles } from './eslint-exceptions.js';
import { warmEslint } from './eslint-shared.js';

// Lints snippets with the repo's real eslint.config.js.
const eslint = await warmEslint();
const IMPORT = "import { describe, it, test } from 'bun:test';\n";

async function lines(code: string): Promise<number[]> {
  const [result] = await eslint.lintText(`${code}\n`, { filePath: 'test/catalog-keys.test.ts' });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId === 'local/no-inactive-test' ? [m.line] : []));
}

describe('local/no-inactive-test', () => {
  test.each([
    "test.skip('x', () => {});",
    "it.only('x', () => {});",
    "test.todo('x');",
    "describe.if(posix)('x', () => {});",
    "test.skipIf(ci)('x', () => {});",
    "test['skip']('x', () => {});",
    "test.skipIf([1])('x', () => {});",
    "test[mode]('x', () => {});",
    "test.concurrent('x', () => {});",
    'const { skip } = test;',
    'const run = test;',
    'const rows = test.each;',
    'later(test);',
    "test.each([])('x', () => {});",
    "describe.each([])('x', () => {});",
    "it['each']([])('x', () => {});",
    "test.each([,])('x', () => {});",
    "test.each([...rows])('x', () => {});",
    "test.each(rows)('x', () => {});",
    "test.each([1].filter(never))('x', () => {});",
    "test.each()('x', () => {});",
    "test.each([] as const)('x', () => {});",
  ])('refuses %s, with the runner imported or global', async (code) => {
    expect(await lines(code)).toEqual([1]);
    expect(await lines(IMPORT + code)).toEqual([2]);
  });

  test('refuses the runner under another name', async () => {
    expect(await lines("import { test as check } from 'bun:test';\ncheck.skip('x', () => {});")).toEqual([2]);
    expect(await lines("import * as bun from 'bun:test';\nbun.test.skip('x', () => {});")).toEqual([1]);
    expect(await lines("import { xit } from 'bun:test';\nxit('x', () => {});")).toEqual([1]);
    expect(await lines("xdescribe('x', () => {});")).toEqual([1]);
  });

  test('accepts the forms that always run, and another object named test', async () => {
    for (const code of [
      "describe('x', () => { test('a', () => {}); it('b', () => {}); });",
      "test.each([1])('x %d', () => {});",
      "test.each([1] as const)('x %d', () => {});",
      "describe.each([...rows, 1])('x %d', () => {});",
    ]) {
      expect(await lines(code)).toEqual([]);
      expect(await lines(IMPORT + code)).toEqual([]);
    }
    expect(await lines('const names = (test: { skip: string }): string => test.skip;')).toEqual([]);
    expect(await lines("import { expect as check } from 'bun:test';\nconst alias = check;")).toEqual([]);
  });

  // The #177 replay was skipped without a word in a shallow clone (#538). A platform without the behavior is the one reason left.
  test('only the POSIX file modes carry an exception', async () => {
    expect(await exceptedFiles('local/no-inactive-test')).toEqual(['test/config-permissions.test.ts']);
  });
});
