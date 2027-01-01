import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { git } from '../scripts/git.js';
import { warmEslint } from './eslint-shared.js';

const ROOT = `${import.meta.dir}/..`;
const eslint = await warmEslint();
const SESSION = 'src/lib/browser-session/index.ts';
const RULE = 'local/no-raw-page-code';
const PAGE = 'src/lib/browser-session/page-scripts.ts';

async function hits(code: string, filePath: string, rule = 'no-restricted-syntax'): Promise<number[]> {
  const [result] = await eslint.lintText(code, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId === rule ? [m.line] : []));
}

// main when JAR-048 was filed: four page functions inside extractSessionFromBrowser.
const BEFORE = '42d17b1';

describe('local/no-raw-page-code', () => {
  test(`fails lint on every inline page function ${SESSION} carried at ${BEFORE}`, async () => {
    expect(await hits(await git(['show', `${BEFORE}:${SESSION}`], ROOT), SESSION, RULE)).toEqual([76, 118, 131, 183]);
    expect(await hits(readFileSync(`${ROOT}/${SESSION}`, 'utf8'), SESSION, RULE)).toEqual([]);
  });

  test('fails a function written in place or bound in the same file, under any static spelling of the member', async () => {
    const code = [
      'declare const page: Record<"evaluate" | "evaluateHandle" | "evaluateAll" | "addInitScript" | "waitForFunction", (code: unknown) => void>;',
      'function named(): number { return 1; }',
      'const arrow = () => 1;',
      'page.evaluate(() => 1);',
      'page.addInitScript(function () { return 1; });',
      'page.waitForFunction(() => true);',
      'page.evaluateHandle(named);',
      'page.evaluateAll(arrow);',
      "page['evaluate'](() => 3);",
      'page[`evaluate`](arrow);',
      'page.evaluate(arrow as () => number);',
    ].join('\n');
    expect(await hits(code, SESSION, RULE)).toEqual([4, 5, 6, 7, 8, 9, 10, 11]);
    expect(await hits(code, 'bin/cli.ts', RULE)).toEqual([4, 5, 6, 7, 8, 9, 10, 11]);
  });

  test('accepts only a function imported by name from the page file, whatever path spells it', async () => {
    const code = [
      "import { hasLoginConfig, readLoginConfig as read } from './page-scripts.js';",
      "import { trapLoginConfig } from '../browser-session/page-scripts.ts';",
      "import * as scripts from './page-scripts.js';",
      "import { extractUidFromJwt } from './jwt.js';",
      'declare const page: { evaluate(code: unknown): void };',
      'page.evaluate(hasLoginConfig);',
      'page.evaluate(read);',
      'page.evaluate(trapLoginConfig);',
      'page.evaluate(scripts.hasLoginConfig);',
      'page.evaluate(extractUidFromJwt);',
      'export function shadow(hasLoginConfig: () => boolean): void { page.evaluate(hasLoginConfig); }',
      'page.evaluate(undeclared);',
    ].join('\n');
    expect(await hits(code, SESSION, RULE)).toEqual([9, 10, 11, 12]);
  });

  test('passes a script given as text, another method and a call without arguments', async () => {
    const code = [
      'declare const page: { evaluate(code?: unknown): void };',
      'declare function script(token: string): string;',
      'declare const untyped: any;',
      "page.evaluate('1 + 1');",
      'page.evaluate(`${script("a")}`);',
      'page.evaluate(script("a"));',
      'page.evaluate();',
      '[1].map(() => 1);',
      'page.evaluate(untyped);',
    ].join('\n');
    expect(await hits(code, SESSION, RULE)).toEqual([9]);
  });

  // JAR-061: a runner read as a value ran page code no call showed.
  test('fails a runner that is not called in place', async () => {
    const code = [
      "import { hasLoginConfig } from './page-scripts.js';",
      'declare const page: { evaluate(code: unknown): void };',
      'page.evaluate.call(page, () => 1);',
      'page.evaluate.apply(page, [() => 1]);',
      'page.evaluate.bind(page)(() => 1);',
      'Reflect.apply(page.evaluate, page, [() => 1]);',
      "Reflect.apply(page['evaluate'], page, [hasLoginConfig]);",
      'const run = page.evaluate;',
      'const { evaluate } = page;',
      "const { 'evaluate': renamed } = page;",
      'export const other = { evaluate: 1, run, evaluate2: evaluate, renamed };',
      'const { evaluate2 } = other;',
      'page.evaluate(hasLoginConfig);',
      'export const kept = evaluate2;',
      'declare function run(code: unknown, runner: unknown): void;',
      'run(hasLoginConfig, page.evaluate);',
    ].join('\n');
    expect(await hits(code, SESSION, RULE)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 16]);
  });

  test('fails a script that holds a function turned into text, and passes one built from text', async () => {
    const code = [
      "import { hasLoginConfig } from './page-scripts.js';",
      'declare const page: { evaluate(code: unknown): void };',
      'declare const flag: boolean;',
      'declare const maybe: (() => number) | string;',
      'declare function script(token: string): string;',
      'const read = (): number => 1;',
      'const bound = `(${read.toString()})()`;',
      "let later = '';",
      'later = `(${read.toString()})()`;',
      "const token = 'a';",
      "const self = `${token}b`;",
      '',
      'page.evaluate(`(${read.toString()})()`);',
      'page.evaluate(`(${hasLoginConfig.toString()})()`);',
      'page.evaluate(`(${read})()`);',
      'page.evaluate(String(read));',
      "page.evaluate('(' + read.toString() + ')()');",
      'page.evaluate((() => 1).toString());',
      "page.evaluate(flag ? '1' : read.toString());",
      'page.evaluate(`${maybe}`);',
      'page.evaluate(`${read.toString() as string}`);',
      'page.evaluate(bound);',
      'page.evaluate(later);',
      'page.evaluate(read.toString().trim());',
      'page.evaluate(`${{ read }.read.name}`);',
      'page.evaluate(`${script(token)} ${token.trim()} ${token.length}`);',
      'page.evaluate(self);',
      "page.evaluate(['a', token].join(''));",
      'page.evaluate(`${token}${read.toString()}`);',
    ].join('\n');
    expect(await hits(code, SESSION, RULE)).toEqual([13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 29]);
  });

  // JAR-066: the text of a function came in through a name whose value the rule could not read.
  test('fails a script that reads a name other than a const of the file', async () => {
    const code = [
      "import { SCRIPT } from './scripts.js';",
      'declare const page: { evaluate(code: unknown): void; url(): string };',
      'declare function script(...parts: unknown[]): string;',
      'declare const ambient: string;',
      "let later = '1';",
      'export function direct(code: string): void { page.evaluate(code); }',
      'export function template(code: string): void { page.evaluate(`(${code})()`); }',
      'export function member(options: { code: string }): void { page.evaluate(options.code); }',
      'export function bound(options: { code: string }): void { const { code } = options; page.evaluate(code); }',
      'export function argument(code: string): void { page.evaluate(script(code)); }',
      'export function created(code: string): void { page.evaluate(script(new String(code))); }',
      "export function list(codes: string[]): void { page.evaluate(codes.join('')); }",
      'export function each(codes: string[]): void { for (const code of codes) page.evaluate(code); }',
      'export function callback(make: () => number): void { page.evaluate(script(make)); }',
      'export function union(code: string | (() => number)): void { page.evaluate(script(code)); }',
      'export class Reader { code = "1"; read(): void { page.evaluate(this.code); } }',
      "export function fallback(code: string): void { const { kept = code } = { kept: '1' }; page.evaluate(kept); }",
      'page.evaluate(SCRIPT);',
      'page.evaluate(ambient);',
      'page.evaluate(later);',
      "later = '2';",
    ].join('\n');
    expect(await hits(code, SESSION, RULE)).toEqual([6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
  });

  test('passes a script built from literals and consts, and the objects its calls work with', async () => {
    const code = [
      "import Solver from '2captcha';",
      'interface Site { url(): string; frame: { url(): string } }',
      'declare const page: { evaluate(code: unknown): void };',
      'declare function script(...parts: unknown[]): string;',
      'declare function read(site: Site): string;',
      "const KEY = 'a';",
      "const { nested } = { nested: 'b' };",
      'page.evaluate(KEY);',
      'page.evaluate(`${KEY}${nested}`);',
      "page.evaluate(script({ key: KEY, 'other': 1 }));",
      'export function outer(site: Site): void {',
      '  const url = site.url();',
      '  const solver = new Solver.Solver(url);',
      '  page.evaluate(script(url, read(site), site.frame.url(), solver));',
      '}',
      'export class Owner { url(): string { return KEY; } run(): void { page.evaluate(script(this.url())); } }',
      'const first: string = second;',
      'const second: string = first;',
      'page.evaluate(first);',
    ].join('\n');
    expect(await hits(code, SESSION, RULE)).toEqual([]);
  });

  // JAR-067: three more Playwright methods run code inside the page.
  test('fails page code given to $eval, $$eval and addScriptTag, and passes the accepted forms', async () => {
    const code = [
      "import { hasLoginConfig } from './page-scripts.js';",
      'declare const page: Record<"$eval" | "$$eval" | "addScriptTag", (...args: unknown[]) => void>;',
      'declare const args: unknown[];',
      'const read = (): number => 1;',
      "page.$eval('a', () => 1);",
      "page.$$eval('a', read);",
      'page.$eval(...args);',
      "page.$eval('a', ...args);",
      'page.addScriptTag({ content: read.toString() });',
      "page.addScriptTag({ url: 'https://example.com/a.js' });",
      "page.addScriptTag({ content: '1', path: 'a.js' });",
      'page.addScriptTag({ ...args });',
      'const run = page.$eval;',
      'const { addScriptTag, $$eval } = page;',
      "page.$eval('a', hasLoginConfig, ...args);",
      "page.$$eval('a', 'document.title');",
      "page.addScriptTag({ content: '1 + 1' });",
      "page.$eval('a');",
      'page.addScriptTag();',
      'export const kept = [run, addScriptTag, $$eval];',
    ].join('\n');
    expect(await hits(code, SESSION, RULE)).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 14]);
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
