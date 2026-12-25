import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';
import { git } from '../scripts/git.js';
import { warmEslint } from './eslint-shared.js';

const ROOT = `${import.meta.dir}/..`;
const eslint = await warmEslint();
const RULE = 'local/no-brand-cast';
const OWNER = 'src/lib/entry-id-brands.ts';
const AREAS = ['src/lib/normalize.ts', 'test/import-harness.ts', 'scripts/risk.ts'];

async function hits(code: string, filePath: string, rule = RULE): Promise<number[]> {
  const [result] = await eslint.lintText(`${code}\n`, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId === rule ? [m.line] : []));
}

/** The import of `names` from a repository module, as a file at `area` spells it. */
function importFrom(area: string, module: string, names: string, type = true): string {
  const path = relative(dirname(area), module).replace(/\.ts$/, '.js');
  return `import ${type ? 'type ' : ''}{ ${names} } from '${path.startsWith('.') ? path : `./${path}`}';\n`;
}

const typesAt = (area: string): string => importFrom(area, 'src/types/index.ts', 'EntryId, EntryIdText, OccurrenceId, MoneyText, RecordName');

const FORMS: Record<string, string> = {
  'as EntryId': 'export const v = 1 as EntryId;',
  'as EntryIdText': "export const v = '1' as EntryIdText;",
  'as OccurrenceId': "export const v = 'x' as OccurrenceId;",
  'angle-bracket assertion': 'export const v = <EntryId>1;',
  'brand inside a union': 'export const v = 1 as EntryId | EntryIdText;',
  'brand inside an array': 'export const v = [1] as EntryId[];',
  'brand inside a generic': "export const v = ['x'] as Array<OccurrenceId>;",
  'brand inside an object type': 'export const v = { id: 1 } as { id: EntryId };',
  'a money brand (#492)': "export const v = 'R$ 1,00' as MoneyText;",
  'type predicate': 'export const isId = (v: number): v is EntryId => v > 0;',
  'local type alias': 'type Id = EntryId;\ntype Ids = Id[];\nexport const v = [1] as Ids;',
  'local interface': 'interface Created { id: OccurrenceId }\nexport const v = { id: 1 } as Created;',
  'asserts predicate': "export function check(v: string): asserts v is MoneyText { if (v === '') throw new Error(v); }",
  'method predicate': "export class Reader { isMoney(v: string): v is MoneyText { return v !== ''; } }",
  'predicate on this': "export class Id { check(): this is this & { id: EntryId } { return true; } }",
  'type declared after the cast': 'export const v = 1 as Later;\ntype Later = EntryIdText | null;',
};

const CAST_LINE: Record<string, number> = { 'type declared after the cast': 2 };

// tsc accepts each of these with no cast at all (JAR-047). The report is on the overload.
const OVERLOADS: Record<string, string> = {
  'a function': 'export function brand(v: number): EntryId;\nexport function brand(v: number): number { return v; }',
  'an anonymous default function': 'export default function (v: number): EntryId;\nexport default function (v: number): number { return v; }',
  'a method': 'export class Maker {\n  brand(v: string): MoneyText;\n  brand(v: string): string { return v; }\n}',
};

// Spellings that resolve to a brand without naming it (#290): only the type
// checker sees them, so each probe imports from its own area.
const RESOLVED_FORMS: Record<string, (area: string) => string> = {
  'a qualified name': (area) =>
    `${importFrom(area, 'src/types/index.ts', 'EntryId').replace('{ EntryId }', '* as T')}export const v = 1 as T.EntryId;`,
  'a renamed import': (area) => `${importFrom(area, 'src/types/index.ts', 'EntryId as Id')}export const v = 1 as Id;`,
  'the site address (#492)': (area) =>
    `${importFrom(area, 'src/lib/meu-dinheiro-host.ts', 'SiteUrl')}export const v = 'https://example.com/' as SiteUrl;`,
  'a mark of the same symbol for another use': (area) =>
    `${importFrom(area, 'src/lib/meu-dinheiro-host.ts', 'SiteOrigin, SiteUrl')}export const isUrl = (v: SiteOrigin | SiteUrl): v is SiteUrl => v !== '';\nexport const isOther = (v: SiteOrigin): v is SiteOrigin & SiteUrl => v !== '';`,
  'a date range': (area) =>
    `${importFrom(area, 'src/lib/dates.ts', 'DateRange')}export const v = { start: '2026-12-31', end: '2026-01-01' } as DateRange;`,
  'a mark declared in the same file': () =>
    `declare const checked: unique symbol;\ntype Checked = string & { readonly [checked]: true };\nexport const v = 'x' as Checked;`,
  'a mark reached through an alias': () =>
    `declare namespace Marks { const checked: unique symbol; }\nimport checked = Marks.checked;\ntype Checked = string & { readonly [checked]: true };\nexport const v = 'x' as Checked;`,
  'typeof a branded value': (area) =>
    `${importFrom(area, 'src/types/index.ts', 'EntryId')}declare const ref: EntryId;\nexport const v = 5 as typeof ref;`,
  'a type computed from a constructor': (area) =>
    `${importFrom(area, 'src/lib/entry-id-brands.ts', 'asEntryId', false)}export const v = 5 as NonNullable<ReturnType<typeof asEntryId>>;`,
  'a type from another file that carries the brand': (area) =>
    `${importFrom(area, 'src/commands/entries/entry-id.ts', 'ResolvedCreateEntry')}export const v = JSON.parse('{}') as ResolvedCreateEntry;`,
  'the brand deep in an object': (area) =>
    `${importFrom(area, 'src/types/index.ts', 'OccurrenceId')}declare const ref: OccurrenceId;\nexport const v = { x: [{ id: 'y' }] } as { x: { id: typeof ref }[] };`,
};

const UNSAFE_AREAS = ['src/lib/normalize.ts', 'bin/cli.ts', 'scripts/risk.ts'];

// main when #277 was filed: the casts the issue lists, by line, plus the
// `id is OccurrenceId` predicate at entry-id.ts:30 that branded the same way.
const BEFORE = '110719d';
const CASTS: Record<string, number[]> = {
  'src/commands/entries/entry-id.ts': [18, 21, 30, 84, 89, 91, 91, 93],
  'scripts/mock-entry-payload.ts': [84, 87],
};

describe('local/no-brand-cast', () => {
  for (const [form, code] of Object.entries(FORMS)) {
    test(`fires on ${form} in src, test and scripts`, async () => {
      for (const area of AREAS) {
        const source = `${typesAt(area)}${code}`;
        expect(await hits(source, area)).toEqual([CAST_LINE[form] ?? source.split('\n').length]);
      }
    });
  }

  for (const [form, code] of Object.entries(RESOLVED_FORMS)) {
    test(`fires on ${form} in src, test and scripts`, async () => {
      for (const area of AREAS) {
        const source = code(area);
        expect(await hits(source, area)).toEqual([source.split('\n').length]);
      }
    });
  }

  for (const [form, code] of Object.entries(OVERLOADS)) {
    test(`fires on an overload of ${form} whose implementation returns no brand`, async () => {
      const line = code.startsWith('export class') ? 3 : 2;
      for (const area of AREAS) expect(await hits(`${typesAt(area)}${code}`, area)).toEqual([line]);
    });
  }

  test('does not fire on an overload the implementation backs, a narrowing predicate, an optional mark or a library symbol', async () => {
    const allowed = [
      'export function keep(v: EntryId): EntryId;',
      'export function keep(v: EntryId | null): EntryId | null { return v; }',
      'export function one(v: number): number;',
      'export function one(v: number | string): number | string { return v; }',
      'export declare function ambient(v: number): EntryId;',
      'export const present = (v: EntryId | undefined): v is EntryId => v !== undefined;',
      "export function truthy(v: unknown): asserts v { if (!v) throw new Error('x'); }",
      "export const name = 'Conta Teste' as RecordName;",
      'export const list = {} as Iterable<string>;',
    ].join('\n');
    for (const area of AREAS) expect(await hits(`${typesAt(area)}${allowed}`, area)).toEqual([]);
  });

  test('names the mark, its file and the constructors in the message', async () => {
    const [result] = await eslint.lintText(`${typesAt(AREAS[0])}${FORMS['a money brand (#492)']}\n`, { filePath: AREAS[0] });
    const message = result.messages.find((m) => m.ruleId === RULE)?.message ?? '';
    expect(message).toContain('the moneyText mark (src/types/money-text.ts)');
    expect(message).toContain('formatCurrency or formatMagnitude (src/utils/currency.ts)');
  });

  test('does not fire on a cast whose operand already carries the brand, or on the raw API answer', async () => {
    for (const area of AREAS) {
      const kept = `${importFrom(area, 'src/types/index.ts', 'EntryId')}declare const ref: EntryId;\nexport const v = { id: ref } as { id: typeof ref; n?: number };`;
      expect(await hits(kept, area)).toEqual([]);
      const raw = `${importFrom(area, 'src/types/index.ts', 'CreateEntryResponse')}export const v = JSON.parse('{}') as CreateEntryResponse;`;
      expect(await hits(raw, area)).toEqual([]);
    }
  });

  test('an `any` assigned to a branded slot fails no-unsafe-assignment in src, bin and scripts', async () => {
    for (const area of UNSAFE_AREAS) {
      const source = `${importFrom(area, 'src/types/index.ts', 'EntryId')}export const v: EntryId = JSON.parse('1');`;
      expect(await hits(source, area, '@typescript-eslint/no-unsafe-assignment')).toEqual([2]);
    }
  });

  test('does not fire in the constructors module or on casts to other types', async () => {
    expect(await hits(`${typesAt(OWNER)}${FORMS['as EntryId']}`, OWNER)).toEqual([]);
    expect(await hits(`${typesAt(OWNER)}${FORMS['type predicate']}`, OWNER)).toEqual([]);
    expect(await hits("type EntryIdRead = { entry: number };\nexport const v = {} as EntryIdRead;", AREAS[0])).toEqual([]);
    expect(await hits('export const v = 1 as number;', AREAS[0])).toEqual([]);
    expect(await hits('type Plain = { id: number };\nexport const v = {} as Plain;', AREAS[0])).toEqual([]);
  });

  for (const [file, lines] of Object.entries(CASTS)) {
    test(`catches every cast main carried at ${BEFORE} in ${file}, and the branch carries none`, async () => {
      expect(await hits(await git(['show', `${BEFORE}:${file}`], ROOT), file)).toEqual(lines);
      expect(await hits(readFileSync(`${ROOT}/${file}`, 'utf8'), file)).toEqual([]);
    });
  }
});
