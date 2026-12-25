import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { git } from '../scripts/git.js';
import { warmEslint } from './eslint-shared.js';

const ROOT = `${import.meta.dir}/..`;
const eslint = await warmEslint();
const SESSION = 'src/lib/browser-session/index.ts';
const PAGE = 'src/lib/browser-session/page-scripts.ts';

async function hits(code: string, filePath: string, rule = 'no-restricted-syntax'): Promise<number[]> {
  const [result] = await eslint.lintText(code, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId === rule ? [m.line] : []));
}

// main when JAR-048 was filed: four page functions inside extractSessionFromBrowser.
const BEFORE = '42d17b1';

describe('code that runs inside the web page', () => {
  test(`fails lint on every inline page function ${SESSION} carried at ${BEFORE}`, async () => {
    expect(await hits(await git(['show', `${BEFORE}:${SESSION}`], ROOT), SESSION)).toEqual([76, 118, 131, 183]);
    expect(await hits(readFileSync(`${ROOT}/${SESSION}`, 'utf8'), SESSION)).toEqual([]);
  });

  test('fails an arrow and a function expression, and passes a named function or a script text', async () => {
    const code = [
      'declare const page: Record<"evaluate" | "addInitScript" | "waitForFunction", (code: unknown) => void>;',
      'function named(): number { return 1; }',
      'page.evaluate(() => 1);',
      'page.addInitScript(function () { return 1; });',
      'page.waitForFunction(() => true);',
      'page.evaluate(named);',
      "page.evaluate('1 + 1');",
      '[1].map(() => 1);',
    ].join('\n');
    expect(await hits(code, SESSION)).toEqual([3, 4, 5]);
  });

  test('refuses in the page file what the page cannot reach, and accepts types and declared globals', async () => {
    const code = [
      "import { t } from '../i18n/index.js';",
      "import type { AuthConfig } from '../../types/index.js';",
      'const LIMIT = 1;',
      'export const NAME = t("labelId");',
      'declare const window: { config?: AuthConfig };',
      'export function read(): unknown { const config = window.config; return config; }',
      "export const load = () => import('../i18n/index.js');",
    ].join('\n');
    // Line 7 is both a top-level variable and an import().
    expect(await hits(code, PAGE)).toEqual([1, 3, 4, 7, 7]);
  });

  test('the page file needs no exception: its window is not a global that holds Bun, and globalThis still is', async () => {
    const page = readFileSync(`${ROOT}/${PAGE}`, 'utf8');
    expect(page).toContain("Object.defineProperty(window, 'loginconfig'");
    expect(page).not.toContain('eslint-disable');
    expect(await hits(page, PAGE, 'local/no-raw-spawn')).toEqual([]);
    expect(await hits("export function run(): void { globalThis.Bun.spawn(['true']); }", PAGE, 'local/no-raw-spawn')).toEqual([1]);
  });
});
