import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { git } from '../scripts/git.js';
import { warmEslint } from './eslint-shared.js';

const eslint = await warmEslint();
const ROOT = join(import.meta.dir, '..');
const RULE = 'local/no-swallowed-rejection';

/** The line and message of each report of the rule. */
async function reports(code: string, filePath = 'src/lib/aliases.ts'): Promise<Array<[number, string | undefined]>> {
  const [result] = await eslint.lintText(`${code}\n`, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m): Array<[number, string | undefined]> => (m.ruleId === RULE ? [[m.line, m.messageId]] : []));
}

const READ = 'declare const read: () => Promise<unknown>;\ndeclare const known: (error: unknown) => boolean;\n';

const IGNORED: Record<string, string> = {
  'a literal': 'export const r = read().catch(() => null);',
  'an empty body': 'export const r = read().catch(() => {});',
  'a return in a block': 'export const r = read().catch(() => { return false; });',
  'a function expression': 'export const r = read().catch(function () { return 0; });',
  'an unread parameter': 'export const r = read().catch((_error) => null);',
  'a value that is not a constant': 'export const r = read().catch(() => read());',
  'the second handler of then': 'export const r = read().then((value) => value, () => null);',
  'a static computed key': "export const r = read()['catch'](() => null);",
  'an optional call': 'export const r = read()?.catch(() => null);',
  'a handler behind a cast': 'export const r = read().catch((() => null) as () => null);',
  'a handler held in a const': 'const ignore = (): null => null;\nexport const r = read().catch(ignore);',
  'a handler declared as a function': 'function ignore(): null { return null; }\nexport const r = read().catch(ignore);',
  'a throw inside a nested function': "export const r = read().catch(() => { const fail = (): never => { throw new Error(); }; return fail; });",
};

const CONSTANT: Record<string, string> = {
  'a literal after a log': 'export const r = read().catch((error: unknown) => { console.warn(error); return null; });',
  'undefined': 'export const r = read().catch((error: unknown) => { console.warn(error); return undefined; });',
  'void 0 and a negative number': 'export const r = read().catch((error: unknown) => (known(error) ? void 0 : -1));',
  'a ternary with one constant branch': 'export const r = read().catch((error: unknown) => (known(error) ? read() : false));',
  'a constant after ??': 'export const r = read().catch((error: unknown) => error ?? null);',
  'a template literal': 'export const r = read().catch((error: unknown) => { console.warn(error); return `x`; });',
  'an empty array': 'export const r = read().catch((error: unknown) => { console.warn(error); return []; });',
  'an array of constants': 'export const r = read().catch((error: unknown) => { console.warn(error); return [null]; });',
  'an object of constants': 'export const r = read().catch((error: unknown) => { console.warn(error); return { ok: false }; });',
  'a constant beside the reject of another Promise': 'const Promise = { reject: (error: unknown): unknown => error };\nexport const r = read().catch((error: unknown) => (known(error) ? null : Promise.reject(error)));',
  'a constant behind a cast': 'export const r = read().catch((error: unknown) => { console.warn(error); return null as unknown; });',
};

const ACCEPTED: Record<string, string> = {
  'a constant only for the expected error': 'export const r = read().catch((error: unknown) => { if (known(error)) return null; throw error; });',
  'a rejection of the others': 'export const r = read().catch((error: unknown) => (known(error) ? null : Promise.reject(error)));',
  'a new error instead': "export const r = read().catch(() => { throw new Error(); });",
  'a value built from the error': 'export const r = read().catch((error: unknown) => String(error));',
  'an object that carries the error': 'export const r = read().catch((error: unknown) => ({ ok: false, error }));',
  'an array that carries the error': 'export const r = read().catch((error: unknown) => [error]);',
  'one read name of a destructured error': 'export const r = read().catch(({ message, name: _name }: Error) => message);',
  'a destructured error': 'export const r = read().catch(({ message }: Error) => message);',
  'a report with no answer': 'export const r = read().catch((error: unknown) => { console.error(error); });',
  'a handler from elsewhere': 'export const r = read().catch(known);',
  'then with one handler': 'export const r = read().then(() => null);',
  'finally': 'export const r = read().finally(() => {});',
  'another method': 'declare const list: { find(f: () => null): void };\nlist.find(() => null);',
};

describe('local/no-swallowed-rejection', () => {
  test('fails on every copy main carried when #489 was filed', async () => {
    const lines: Record<string, number[]> = {};
    for (const file of ['src/lib/browser-session/index.ts', 'src/lib/browser-session/profile-copy.ts', 'src/commands/entries/import/ai.ts']) {
      lines[file] = (await reports(await git(['show', `6f79750:${file}`], ROOT), file)).map(([line]) => line);
    }
    expect(lines).toEqual({
      'src/lib/browser-session/index.ts': [121, 140, 194],
      'src/lib/browser-session/profile-copy.ts': [39],
      'src/commands/entries/import/ai.ts': [34],
    });
  });

  for (const [name, code] of Object.entries(IGNORED)) {
    test(`refuses a handler that ignores its error: ${name}`, async () => {
      expect((await reports(READ + code)).map(([, message]) => message)).toEqual(['ignored']);
    });
  }

  for (const [name, code] of Object.entries(CONSTANT)) {
    test(`refuses a handler that answers a constant: ${name}`, async () => {
      expect((await reports(READ + code)).map(([, message]) => message)).toEqual(['constant']);
    });
  }

  for (const [name, code] of Object.entries(ACCEPTED)) {
    test(`accepts ${name}`, async () => {
      expect(await reports(READ + code)).toEqual([]);
    });
  }

  test('covers bin, scripts and test', async () => {
    const code = `${READ}${IGNORED['a literal']}`;
    for (const file of ['bin/cli.ts', 'scripts/risk.ts', 'test/helpers.ts']) {
      expect((await reports(code, file)).map(([, message]) => message)).toEqual(['ignored']);
    }
  });
});
