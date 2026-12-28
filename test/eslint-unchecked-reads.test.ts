import { describe, expect, test } from 'bun:test';
import { TYPED_READ_BACKLOG } from '../eslint-rules/restricted-syntax.js';
import { git } from '../scripts/git.js';
import { warmEslint } from './eslint-shared.js';

const ROOT = `${import.meta.dir}/..`;
const eslint = await warmEslint();
const CARDS = 'src/lib/api/cards.ts';

async function hits(code: string, filePath = CARDS): Promise<number[]> {
  const [result] = await eslint.lintText(code, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId === 'no-restricted-syntax' && m.message.startsWith('Ask for request<unknown>') ? [m.line] : []));
}

// main when JAR-052 was filed: entries create read the closing from this invoice.
const BEFORE = '3b4b637';

describe('a GET of the API client whose answer nothing checked', () => {
  test(`fails lint on the invoice read ${CARDS} carried at ${BEFORE}`, async () => {
    const old = await git(['show', `${BEFORE}:${CARDS}`], ROOT);
    expect(old.split('\n')[24]).toContain("request<CardInvoiceResponse>('GET'");
    expect(await hits(old)).toEqual([25]);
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
    expect(await hits(code)).toEqual([2, 3, 4, 5, 6]);
  });

  test('excepts only the reads still in the backlog, so the list only shrinks', async () => {
    const files = [...new Bun.Glob('src/lib/api/*.ts').scanSync(ROOT)].filter((path) => path !== 'src/lib/api/request.ts');
    const typed: string[] = [];
    for (const path of files) {
      const code = await Bun.file(`${ROOT}/${path}`).text();
      expect({ path, lines: await hits(code, path) }).toEqual({ path, lines: [] });
      for (const [, name = ''] of code.matchAll(/function (\w+)/g)) {
        if (TYPED_READ_BACKLOG.includes(name) && (await hits(code.replace(`function ${name}`, `function ${name}Again`), path)).length > 0) typed.push(name);
      }
    }
    expect(typed.sort()).toEqual([...TYPED_READ_BACKLOG].sort());
  });
});
