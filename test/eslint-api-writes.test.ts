import { describe, expect, test } from 'bun:test';
import * as restrictedSyntax from '../eslint-rules/restricted-syntax.js';
import { git } from '../scripts/git.js';
import { warmEslint } from './eslint-shared.js';

const ROOT = `${import.meta.dir}/..`;
const eslint = await warmEslint();

async function hits(code: string, filePath: string): Promise<number[]> {
  const [result] = await eslint.lintText(code, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId === 'local/no-raw-writer-import' ? [m.line] : []));
}

// main when #354 was filed: budget-write.ts posted the budget goals itself.
const BEFORE = '2891978';

describe('local/no-raw-writer-import', () => {
  test(`fails lint on the copy src/commands/budget-write.ts carried at ${BEFORE}`, async () => {
    const path = 'src/commands/budget-write.ts';
    const old = await git(['show', `${BEFORE}:${path}`], ROOT);
    expect(old).toContain("import { fetchCategories, apiPost } from '../lib/api.js';");
    expect(await hits(old, path)).toEqual([9]);
  });

  test('names the fix in its message', async () => {
    const [result] = await eslint.lintText("import { apiPost } from '../lib/api.js';\n", { filePath: 'src/commands/budget-write.ts' });
    const message = result.messages.find((m) => m.ruleId === 'local/no-raw-writer-import')?.message;
    expect(message).toContain('add a named function for the endpoint to its resource module there');
  });

  test('fails every write import outside the client and passes reads and named writers', async () => {
    const command = [
      "import { apiGet, saveBudgetGoals } from '../lib/api.js';",
      "import { apiPost as post } from '../lib/api.js';",
      "import { request } from '../lib/api/request.js';",
      "export { apiDelete } from '../lib/api.js';",
      "import { apiPut } from '../lib/api';",
    ].join('\n');
    expect(await hits(command, 'src/commands/budget-write.ts')).toEqual([2, 3, 4, 5]);
    const lib = ["import { fetchSavingsGoals } from './api.js';", "import { apiPost } from './api/request.js';"].join('\n');
    expect(await hits(lib, 'src/lib/savings-goals.ts')).toEqual([2]);
    expect(await hits("import { apiPost } from '../src/lib/api.js';\n", 'bin/cli.ts')).toEqual([1]);
    expect(await hits("export * from './api.js';\n", 'src/lib/savings-goals.ts')).toEqual([1]);
    // src/types/api.ts is another module named api.
    expect(await hits("export * from './api.js';\n", 'src/types/index.ts')).toEqual([]);
  });

  // The ban was a regex over the written path, so a path that reached the
  // request core another way passed (#390). The rule resolves it first.
  test('resolves the import path before it compares it', async () => {
    const command = [
      "import { request as r } from '../lib/api/../api/request.js';",
      "import { apiGet } from '../lib/api/request.js';",
      "import { apiPost } from './../lib/./api.js';",
      "export * from '../lib/api/request';",
      "import * as core from '../lib/api/request.js';",
      "import * as client from '../lib/api.js';",
      "import type { HttpMethod } from '../lib/api/request.js';",
      "import { saveBudgetGoals } from '../commands/../lib/api.js';",
    ].join('\n');
    expect(await hits(command, 'src/commands/budget-write.ts')).toEqual([1, 2, 3, 4, 5]);
    // The facade exports no raw writer, so its namespace stays allowed.
  });

  // AGENTS.md lists a literal import() of the request core as refused; nothing tested it (#399).
  test('fails a literal import() of the request core, not of the facade or a computed path', async () => {
    const command = [
      "const core = await import('../lib/api/request.js');",
      "const same = await import('../lib/api/../api/request');",
      "const client = await import('../lib/api.js');",
      "const path = '../lib/api/request.js';",
      'const computed = await import(path);',
      "export { core, same, client, computed };",
    ].join('\n');
    expect(await hits(command, 'src/commands/budget-write.ts')).toEqual([1, 2]);
  });

  test('passes the client\'s own imports, where the same imports fail outside it', async () => {
    const owner = "import { apiPost, request } from './request.js';\nexport const save = (body: unknown) => apiPost('/v1/x', body);\n";
    expect(await hits(owner, 'src/lib/api/savings-goals.ts')).toEqual([]);
    expect(await hits(owner.replace('./request.js', './api/request.js'), 'src/lib/savings-goals.ts')).toEqual([1, 1]);
  });
});

async function leaks(code: string, filePath: string): Promise<number[]> {
  const [result] = await eslint.lintText(code, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId === 'no-restricted-syntax' ? [m.line] : []));
}

const CLIENT_FILES = [
  'src/lib/api.ts',
  ...[...new Bun.Glob('src/lib/api/*.ts').scanSync(ROOT)].filter((path) => path !== 'src/lib/api/request.ts').sort(),
];

describe('a raw API writer handed out of the client (#358)', () => {
  test(`fails lint on the copy src/lib/api.ts carried at ${BEFORE}`, async () => {
    const path = 'src/lib/api.ts';
    const old = await git(['show', `${BEFORE}:${path}`], ROOT);
    expect(old).toContain("export { apiGet, apiPost } from './api/request.js';");
    expect(await leaks(old, path)).toEqual([5]);
  });

  test('fails the mutation #358 names: a resource module reexporting apiPost, alias or not', async () => {
    const path = 'src/lib/api/savings-goals.ts';
    const current = await Bun.file(`${ROOT}/${path}`).text();
    const lines = current.split('\n').length;
    expect(await leaks(`${current}export { apiPost } from './request.js';\n`, path)).toEqual([lines]);
    expect(await leaks(`${current}export { apiPost as postIt } from './request.js';\n`, path)).toEqual([lines]);
  });

  test('names the fix in its message', async () => {
    const [result] = await eslint.lintText("export { request } from './request.js';\n", { filePath: 'src/lib/api/cards.ts' });
    const message = result.messages.find((m) => m.ruleId === 'no-restricted-syntax')?.message;
    expect(message).toContain('add a named function for the endpoint to the resource module in src/lib/api/');
  });

  test('fails every syntactic way to pass a writer on', async () => {
    const path = 'src/lib/api/budget.ts';
    const imported = "import { apiPost, apiPut, apiDelete, request } from './request.js';\n";
    const variants: [string, string][] = [
      ['local reexport', 'export { apiPut };'],
      ['local alias', 'export { apiDelete as remove };'],
      ['default export', 'export default request;'],
      ['object', 'export const writers = { apiPost };'],
      ['object property', 'export const writers = { post: apiPost };'],
      ['class field', 'export class Writers { static post = apiPost; }'],
      ['variable', 'export const post = apiPost;'],
      ['argument', 'export const all = [apiPost].map((writer) => writer);'],
      ['member read', 'export const bound = apiPost.bind(null);'],
    ];
    for (const [name, line] of variants) {
      expect({ name, lines: await leaks(imported + line, path) }).toEqual({ name, lines: [2] });
    }
    expect(await leaks("import { apiPost as postIt } from './request.js';\n", path)).toEqual([1]);
    expect(await leaks("export * from './request.js';\n", path)).toEqual([1]);
    expect(await leaks("export * from './api/request.js';\n", 'src/lib/api.ts')).toEqual([1]);
    expect(await leaks("import * as raw from './request.js';\nexport const post = raw.apiPost;\n", path)).toEqual([1]);
    expect(await leaks("import * as raw from './request.ts';\n", path)).toEqual([1]);
    expect(await leaks("import core, * as raw from './request.js';\nexport const post = raw.apiPost;\n", path)).toEqual([1]);
  });

  test('fails a local binding that shadows a writer name, with its own message', async () => {
    const path = 'src/lib/api/budget.ts';
    const shadows = [
      'export const url = (request: { url: string }) => request.url;',
      'export function f(apiPost = 1) { return apiPost; }',
      'const apiPut = 1;',
      'try { f(); } catch (request) { void request; }',
    ];
    for (const code of shadows) {
      const [result] = await eslint.lintText(code, { filePath: path });
      const renames = result.messages.filter((m) => m.ruleId === 'no-restricted-syntax' && m.message.startsWith('Rename this binding'));
      expect({ code, renames: renames.length }).toEqual({ code, renames: 1 });
    }
  });

  test('passes calls, keys and type queries of the same names, and request.ts itself', async () => {
    const path = 'src/lib/api/budget.ts';
    const uses = [
      "import { apiPost, request } from './request.js';",
      "export const save = (body: unknown) => apiPost('/v1/x', body);",
      "export const read = () => request<unknown>('GET', '/v1/x');",
      'export const shape = { request: 1, apiPost: 2 };',
      'export const field = shape.request;',
      'export type Request = typeof request;',
    ].join('\n');
    expect(await leaks(uses, path)).toEqual([]);
    expect(await leaks("export * from './budget.js';\nexport { apiGet } from './api/request.js';\n", 'src/lib/api.ts')).toEqual([]);
    const owner = await Bun.file(`${ROOT}/src/lib/api/request.ts`).text();
    expect(owner).toContain('export const apiPost');
    expect(await leaks(`${owner}export { apiPost as postIt };\n`, 'src/lib/api/request.ts')).toEqual([]);
  });

  test('passes every client module as it stands', async () => {
    expect(CLIENT_FILES).toContain('src/lib/api/budget.ts');
    for (const path of CLIENT_FILES) {
      const code = await Bun.file(`${ROOT}/${path}`).text();
      expect({ path, lines: await leaks(code, path) }).toEqual({ path, lines: [] });
    }
  });
});

const CARDS = 'src/lib/api/cards.ts';

async function uncheckedReads(code: string, filePath = CARDS): Promise<number[]> {
  const [result] = await eslint.lintText(code, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId === 'no-restricted-syntax' && m.message.startsWith('Ask for request<unknown>') ? [m.line] : []));
}

// main when JAR-052 was filed: entries create read the closing from this invoice.
const BEFORE_CONTRACT = '3b4b637';

describe('a GET of the API client whose answer nothing checked', () => {
  test(`fails lint on the invoice read ${CARDS} carried at ${BEFORE_CONTRACT}`, async () => {
    const old = await git(['show', `${BEFORE_CONTRACT}:${CARDS}`], ROOT);
    expect(old.split('\n')[24]).toContain("request<CardInvoiceResponse>('GET'");
    expect(await uncheckedReads(old)).toEqual([25]);
  });

  test('fails a named, inferred, any or union type, in any kind of function, and passes unknown and the writes', async () => {
    const code = [
      "import { request } from './request.js';",
      "export async function typed(): Promise<number> { return request<number>('GET', '/x'); }",
      "export function inferred(): Promise<number> { return request('GET', '/x'); }",
      "export const arrow = () => request<number | unknown[]>('GET', '/x');",
      "export const loose = () => request<any>('GET', '/x');",
      "export const fetchTags = () => request<number>('GET', '/x');",
      "export const read = () => request<unknown>('GET', '/x');",
      "export const write = () => request<number>('POST', '/x', {});",
    ].join('\n');
    expect(await uncheckedReads(code)).toEqual([2, 3, 4, 5, 6]);
  });

  test('excepts only the reads still in the backlog, so the list only shrinks', async () => {
    const backlog = restrictedSyntax.TYPED_READ_BACKLOG;
    const typed: string[] = [];
    for (const path of CLIENT_FILES) {
      const code = await Bun.file(`${ROOT}/${path}`).text();
      expect({ path, lines: await uncheckedReads(code, path) }).toEqual({ path, lines: [] });
      for (const [, name = ''] of code.matchAll(/function (\w+)/g)) {
        if (backlog.includes(name) && (await uncheckedReads(code.replace(`function ${name}`, `function ${name}Again`), path)).length > 0) typed.push(name);
      }
    }
    expect(typed.sort()).toEqual([...backlog].sort());
  });
});
