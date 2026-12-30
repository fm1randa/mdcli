import { describe, expect, test } from 'bun:test';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import local from '../eslint-rules/index.js';
import { warmEslint } from './eslint-shared.js';

// Lints snippets with the repo's real eslint.config.js. The paths must be
// existing files: typed linting (projectService) rejects files outside the
// TS project, and lintText lints the given text instead of the file on disk.
const eslint = await warmEslint();

const COMMAND = 'src/commands/cards.ts';
const OTHER_SRC = 'src/lib/normalize.ts';
const CARD_INVOICE = 'src/commands/entries/card-invoice.ts';
const TEST = 'test/import-harness.ts';
const BIN = 'bin/cli.ts';
const TYPE = 'src/commands/entries/type.ts';

async function localRules(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(`${code}\n`, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId?.startsWith('local/') ? [m.ruleId] : []));
}

describe('local/no-registry-name-resolution', () => {
  // Accepted outside src/lib/reference.ts (#393, #395): the nome of an Account,
  // Category or Tag is shown (t(), logger), stored as a value (never a key) or
  // sorted; anything else fails, and the Aliases are never read. Every copy
  // below passes as long as it sits in the owner.
  const RULE = 'local/no-registry-name-resolution';
  const OWNER = 'src/lib/reference.ts';
  const declarations = "import type { Account, Category, TagsResponse } from '../types/index.js';\ndeclare const items: Account[];\ndeclare const categories: Category[];\ndeclare const tags: TagsResponse;\ndeclare const input: string;\ndeclare function sameName(a: string, b: string): boolean;\ndeclare function nameKey(a: string): string;\nimport { t } from '../lib/i18n/index.js';\nimport { logger } from '../utils/logger.js';";

  const copies = {
    // #77/#172/#182: entries and categories --move-to filtered by status and name.
    'the entries copy (#182)': 'export const active = categories.find((c) => c.status && sameName(c.nome, input));',
    'the categories copy (#182)': 'export const active = categories.filter((c) => c.status && sameName(c.nome, input));',
    // #382: name match and status check split across two callbacks.
    'the split import copy (#382)': 'export function check(): number | undefined {\n  const same = tags.filter((tag) => sameName(tag.nome, input));\n  return same.filter((tag) => tag.status)[0]?.id;\n}',
    // #393: a hand-rolled lookup with no status check, which the old rule let through.
    'a hand-rolled lookup with no status check': 'export const id = items.find((a) => a.nome.toLowerCase() === input.toLowerCase())?.id;',
    'the operands reversed': 'export const id = items.find((a) => input === a.nome)?.id;',
    'a computed key': "export const id = items.find((a) => a['nome'] === input)?.id;",
    'a template key': 'export const id = items.find((a) => a[`nome`] === input)?.id;',
    'an optional chain': 'export const hit = items[0]?.nome === input;',
    'a non-null assertion and a ternary': 'export const hit = (items[0]!.nome ?? \'\') !== input ? 1 : 2;',
    'a wrapping call': 'export const id = items.find((a) => nameKey(a.nome) == nameKey(input))?.id;',
    'a string match method': 'export const id = items.find((a) => a.nome.toLowerCase().includes(input))?.id;',
    'the name as a match argument': 'export const id = items.find((a) => input.startsWith(a.nome))?.id;',
    'a bare sameName on a record': 'export const id = items.find((a) => sameName(a.nome, input))?.id;',
    // #395: the forms the comparison list of #393 let through.
    'a name cache keyed by nome (the one #394 removed)': 'export const id = new Map(items.map((a) => [a.nome, a.id])).get(input);',
    'a Set of names': 'export const known = new Set(tags.map((tag) => tag.nome)).has(input);',
    'Object.fromEntries keyed by nome': 'export const id = Object.fromEntries([[items[0]!.nome, items[0]!.id]])[input];',
    'localeCompare outside a sort': 'export const id = items.find((a) => !a.nome.localeCompare(input))?.id;',
    'a switch on the name': "export function kind(): number {\n  switch (items[0]?.nome) {\n    case 'Moradia': return 1;\n    default: return 0;\n  }\n}",
    'a name copied to a binding first': 'export function hit(): boolean {\n  const name = items[0]?.nome;\n  return name === input;\n}',
    'a destructured nome': 'export const id = categories.find(({ nome }) => nome === input)?.id;',
    'a name returned to the caller': 'export function nameOf(a: Account): string { return a.nome; }\nexport const hit = nameOf(items[0]!) === input;',
    'a name keyed in an object': 'export const byName = { [items[0]!.nome]: 1 };',
    // #409: the rule follows the RecordName value, not the `.nome` syntax, so a copy keeps it.
    'a name copied to a property, then compared': 'export const id = items.map((a) => ({ id: a.id, label: a.nome })).find((x) => x.label === input)?.id;',
    'a name read back from a Map entry': 'export const id = [...new Map(items.map((a) => [a.id, a.nome]))].find(([, n]) => n === input)?.[0];',
    'a name read back from a Map by id': 'const names = new Map(tags.map((tag) => [tag.id, tag.nome]));\nexport const hit = names.get(1) === input;',
    'a name searched in Object.values': 'export const hit = Object.values({ n: items[0]!.nome }).includes(input);',
    'a name cache filled by Map.set': 'export const ids = new Map<string, number>();\nfor (const a of items) ids.set(a.nome, a.id);',
    'a name read from a spread copy': 'export const id = items.find((a) => ({ ...a }).nome === input)?.id;',
    'a structural callback parameter': 'export const id = items.find((x: { nome: string }) => x.nome === input)?.id;',
    'a structural helper': 'function named(x: { nome: string }): boolean {\n  return x.nome === input;\n}\nexport const id = categories.find((c) => named(c))?.id;',
    'a sort comparator that compares to the input': 'export const first = items.toSorted((a) => (a.nome === input ? -1 : 1))[0];',
    'a two-parameter comparator that compares to the input': 'export const first = items.toSorted((a, b) => (a.nome === input ? -1 : b.id - a.id))[0];',
    'a key held in a const': "const K = 'nome';\nexport const id = items.find((a) => a[K] === input)?.id;",
    'a message compared to the input': "export const id = items.find((a) => t('x', a.nome) === input)?.id;",
    'a name in a template, then compared': 'const names = new Map(tags.map((tag) => [tag.id, tag.nome]));\nexport const hit = `${names.get(1) ?? \'\'}` === input;',
    'a name from a Map in a switch': "const names = new Map(tags.map((tag) => [tag.id, tag.nome]));\nexport function kind(): number {\n  switch (names.get(1)) {\n    case 'Lazer': return 1;\n    default: return 0;\n  }\n}",
    'a name from a Map through a string method': 'const names = new Map(tags.map((tag) => [tag.id, tag.nome]));\nexport const hit = names.get(1)?.startsWith(input);',
    'a name from a Map as an object key': 'const names = new Map(tags.map((tag) => [tag.id, tag.nome]));\nexport const byName = { [names.get(1) ?? \'\']: 1 };',
    'a name from a Map as a member key': 'declare const byName: Record<string, number>;\nconst names = new Map(tags.map((tag) => [tag.id, tag.nome]));\nexport const id = byName[names.get(1) ?? \'\'];',
    'a name from a Map as a switch case': "const names = new Map(tags.map((tag) => [tag.id, tag.nome]));\nexport function kind(): number {\n  switch (input) {\n    case names.get(1): return 1;\n    default: return 0;\n  }\n}",
    'a name from a Map as a string method argument': 'const names = new Map(tags.map((tag) => [tag.id, tag.nome]));\nexport const hit = input.startsWith(names.get(1) ?? \'\');',
    'a name from a Map searched in a list': 'const names = new Map(tags.map((tag) => [tag.id, tag.nome]));\nexport const hit = [input].includes(names.get(1) ?? \'\');',
    'a list of names searched': 'const names = new Map(tags.map((tag) => [tag.id, tag.nome]));\nexport const at = Array.from(names.values()).indexOf(input);',
    'a structural list parameter': 'function named(xs: { nome: string }[]): boolean {\n  return xs.some((x) => x.nome === input);\n}\nexport const hit = named(tags);',
    'a name from a Map as a Map.set key': "const names = new Map(tags.map((tag) => [tag.id, tag.nome]));\nexport const ids = new Map<string, number>();\nids.set(names.get(1) ?? '', 1);",
    'a message with a name from a Map compared': "const names = new Map(tags.map((tag) => [tag.id, tag.nome]));\nexport const hit = t('x', names.get(1)) === input;",
    'a destructured nome returned': 'export function nameOf({ nome }: Account): string {\n  return nome;\n}',
    'a Set of names from a Map': 'const names = new Map(tags.map((tag) => [tag.id, tag.nome]));\nexport const known = new Set(names.values()).has(input);',
    // #413: the test of a `&&` or a ternary reads the name, it does not carry it to the stored value.
    'the left of && in a stored value': 'export const rows = items.map((a) => ({ id: a.id, shown: a.nome && input }));',
    'a ternary test in a stored value': "export const rows = items.map((a) => ({ id: a.id, shown: a.nome ? input : '-' }));",
  };
  for (const [name, code] of Object.entries(copies)) {
    test(`fires on ${name}, and not in the owner`, async () => {
      expect(await localRules(`${declarations}\n${code}`, COMMAND)).toEqual([RULE]);
      expect(await localRules(`${declarations}\n${code}`, OWNER)).toEqual([]);
    });
  }

  const aliasReads = {
    'a getAliases import': "import { getAliases } from '../lib/aliases.js';\nexport const id = getAliases('tags').find((alias) => alias.name === 'x')?.id;",
    'a renamed getAliases import': "import { getAliases as aliases } from '../lib/aliases.js';\nexport const list = aliases('accounts');",
  };
  for (const [name, code] of Object.entries(aliasReads)) {
    test(`fires on ${name}`, async () => {
      expect(await localRules(code, COMMAND)).toEqual([RULE]);
    });
  }

  const displays = {
    'a message argument': "export const m = t('x', items[0]?.nome);",
    'a logger argument through a template': 'logger.info(`${tags[0]?.nome ?? \'-\'}`);',
    'a name map': 'export const names = new Map(items.map((a) => [a.id, a.nome]));',
    'a fallback in a map value': 'export const names = new Map(categories.map((c) => [c.id, c.nomeRel || c.nome]));',
    'a Map set value': 'export const names = new Map<number, string>();\nfor (const tag of tags) names.set(tag.id, tag.nome);',
    'an object property': 'export const rows = items.map((a) => ({ id: a.id, name: a.nome }));',
    'a sort': 'export const sorted = [...items].sort((a, b) => (a.nome.toLowerCase() < b.nome.toLowerCase() ? -1 : 1));',
    'a sort through non-null assertions': 'export const sorted = categories.toSorted((a, b) => a.nome!.localeCompare(b.nome!));',
    'a localeCompare sort': 'export const sorted = categories.toSorted((a, b) => a.nome.localeCompare(b.nome));',
    'a table row value': 'export const row = [String(items[0]?.id), items[0]?.nome ?? \'-\'];',
    // #395: an account type is a fixed meta list, not a registry record; accounts/create.ts dropped its disable.
    'a nome of another type': "declare const types: { id: number; nome: string }[];\nexport const type = types.find((x) => x.nome === input);",
    'two plain strings through sameName': "export const same = sameName('Moradia', input);",
    // #409: a copy of the name is still shown, stored and passed on.
    'a copied name shown': "export const lines = items.map((a) => ({ label: a.nome })).map((x) => t('x', x.label));",
    'a Map entry shown': 'const names = new Map(tags.map((tag) => [tag.id, tag.nome]));\nfor (const [id, name] of names) logger.info(`${id} ${name}`);',
    'a name from a Map in a table row': "const names = new Map(tags.map((tag) => [tag.id, tag.nome]));\nexport const row = [String(1), names.get(1) ?? '-'];",
    'a name stored in an object passed on': 'declare function save(row: { name: string }): void;\nsave({ name: items[0]!.nome });',
    'a record passed whole and a typed callback': 'declare function show(a: Account): string;\nexport const shown = items.filter((a: Account) => a.status).map((a) => show(a));',
    'a list of records passed to a generic': 'declare function first<R extends { nome: string }>(xs: readonly R[]): R | undefined;\nexport const head = first(tags);',
    'a name from a Map pushed to a row': "const names = new Map(tags.map((tag) => [tag.id, tag.nome]));\nexport const row: string[] = [];\nrow.push(names.get(1) ?? '-');",
    // #413: the right of a `&&` and a ternary branch carry the name to the stored value.
    'the right of && in a stored value': 'export const rows = items.map((a) => ({ id: a.id, name: a.status && a.nome }));',
    'a ternary branch in a stored value': "export const rows = items.map((a) => ({ id: a.id, name: a.status ? a.nome : '-' }));",
  };
  for (const [name, code] of Object.entries(displays)) {
    test(`does not fire on ${name}`, async () => {
      expect(await localRules(`${declarations}\n${code}`, COMMAND)).toEqual([]);
    });
  }

  test('without type information counts every nome, and nothing else, outside the accepted places', () => {
    const code = [
      'export const byId = items.find((a) => a.id === 1);',
      'export const byName = items.find((a) => a.nome === input);',
      'export const names = new Map(items.map((a) => [a.id, a.nome]));',
      'export const sorted = items.toSorted((a, b) => (a.nome < b.nome ? -1 : 1));',
    ].join('\n');
    const messages = new Linter().verify(code, [{
      files: ['**/*.ts'],
      plugins: { local },
      languageOptions: { parser: tseslint.parser },
      rules: { [RULE]: 'error' },
    }], { filename: COMMAND });
    expect(messages.map((message) => message.line)).toEqual([2]);
  });

  // JAR-062: only the t() of the catalogs and the CLI's logger show a name; a homonym may compare it.
  test('fires on a name given to another function called t or another object called logger', async () => {
    const own = "import type { Account } from '../types/index.js';\ndeclare const items: Account[];\n";
    const translate = "const t = (key: string, name?: string): boolean => name === key;\nexport const hit = t('Lazer', items[0]?.nome);";
    const log = "const logger = { info: (name?: string): boolean => name === 'Lazer' };\nexport const hit = logger.info(items[0]?.nome);";
    expect(await localRules(own + translate, COMMAND)).toEqual([RULE]);
    expect(await localRules(own + log, COMMAND)).toEqual([RULE]);
  });

  // #413: only the comparator itself is a sort; a function nested in it compares names like any other code.
  test('fires on both names compared in a function nested in a sort comparator', async () => {
    const code = 'export const sorted = items.toSorted((a, b) => [0].map(() => (a.nome < b.nome ? -1 : 1))[0]!);';
    expect(await localRules(`${declarations}\n${code}`, COMMAND)).toEqual([RULE, RULE]);
  });

  // #413: RecordName is the brand src/types/record-name.ts declares, not any branded string of a type named Account.
  test('does not fire on a local type named Account whose name carries a brand of its own', async () => {
    const code = "interface Account { id: number; nome: string & { readonly mark: true } }\ndeclare const items: Account[];\ndeclare const input: string;\nexport const id = items.find((a) => a.nome === input)?.id;";
    expect(await localRules(code, COMMAND)).toEqual([]);
  });
});

describe('local/no-ambient-clock', () => {
  // The forms the commands used before now()/today() existed.
  const reads = {
    'new Date()': "import { toLocalDateString } from '../lib/dates.js';\nexport const d = toLocalDateString(new Date());",
    'Date.now()': 'export const id = Date.now();',
    "Date['now']()": "export const id = Date['now']();",
    'globalThis.Date.now()': 'export const id = globalThis.Date.now();',
    'new globalThis.Date()': 'export const d = new globalThis.Date();',
  };
  for (const [form, code] of Object.entries(reads)) {
    test(`fires on ${form} in src/commands`, async () => {
      expect(await localRules(code, COMMAND)).toEqual(['local/no-ambient-clock']);
      expect(await localRules(code, CARD_INVOICE)).toEqual(['local/no-ambient-clock']);
    });
  }

  test('does not fire on a Date built from a value or outside src/commands', async () => {
    expect(await localRules("export const d = new Date('2026-10-26T00:00:00');", COMMAND)).toEqual([]);
    expect(await localRules('export const d = new Date(2026, 9, 26);', COMMAND)).toEqual([]);
    expect(await localRules(reads['new Date()'].replace('../lib/', './'), OTHER_SRC)).toEqual([]);
  });
});

describe('local/no-literal-since', () => {
  test('fires on a fixed YYYY-MM-DD right after --since in tests', async () => {
    expect(await localRules("export const args = ['entries', 'import', 'list', '--since', '2026-10-01'];", TEST)).toEqual(['local/no-literal-since']);
    expect(await localRules('export const args = [`--since`, `2026-09-15`, `--json`];', TEST)).toEqual(['local/no-literal-since']);
  });

  test('fires on the inline --since=YYYY-MM-DD form', async () => {
    expect(await localRules("export const args = ['entries', 'import', 'list', '--since=2026-10-01'];", TEST)).toEqual(['local/no-literal-since']);
    expect(await localRules('export const arg = `--since=2026-10-01`;', TEST)).toEqual(['local/no-literal-since']);
  });

  test('fires on --since and a fixed date as adjacent call arguments', async () => {
    expect(await localRules("export const args: string[] = [];\nargs.push('--since', '2026-10-01');", TEST)).toEqual(['local/no-literal-since']);
  });

  test('does not fire on a computed date, an invalid input, or another flag', async () => {
    expect(await localRules("declare const SINCE: string;\nexport const args = ['--since', SINCE];", TEST)).toEqual([]);
    expect(await localRules("export const args = ['--since', 'not-a-date', '--since', '22/10/2026'];", TEST)).toEqual([]);
    expect(await localRules("export const args = ['--search-from', '2026-10-01'];", TEST)).toEqual([]);
    expect(await localRules("declare const SINCE: string;\nexport const args = [`--since=${SINCE}`];\nargs.push('--since', SINCE);", TEST)).toEqual([]);
    expect(await localRules("export const args = ['--since=yesterday'];\nargs.push('--json', '2026-10-01');", TEST)).toEqual([]);
  });
});

describe('local/no-type-sign-ternary', () => {
  test('fires on a ternary comparing the type to r outside type.ts', async () => {
    expect(await localRules("declare const tipo: string;\nexport const sign = tipo === 'r' ? 1 : -1;", COMMAND)).toEqual(['local/no-type-sign-ternary']);
    expect(await localRules("declare const tipo: string;\nexport const sign = tipo !== 'r' ? -1 : 1;", OTHER_SRC)).toEqual(['local/no-type-sign-ternary']);
    expect(await localRules("declare const tipo: string;\nexport const sign = tipo == 'r' ? 1 : -1;", COMMAND)).toEqual(['local/no-type-sign-ternary']);
  });

  test('does not fire in type.ts or on other comparisons', async () => {
    expect(await localRules("declare const tipo: string;\nexport const sign = tipo === 'r' ? 1 : -1;", TYPE)).toEqual([]);
    expect(await localRules("declare const tipo: string;\nexport const sign = tipo === 'd' ? -1 : 1;", COMMAND)).toEqual([]);
    expect(await localRules("declare const ok: boolean;\nexport const label = ok ? 'yes' : 'no';", COMMAND)).toEqual([]);
  });

  test.each([
    ['the card invoice copy', "value > 0 ? 'r' : 'd'"],
    ['the import copies', "value < 0 ? 'd' : 'r'"],
    ['another test', "Math.sign(value) === -1 ? 'd' : 'r'"],
    ['a third branch after it', "value < 0 ? 'd' : value > 0 ? 'r' : null"],
    ['a third branch before it', "value === 0 ? null : value < 0 ? 'd' : 'r'"],
    ['a cast', "value < 0 ? ('d' as const) : ('r' satisfies string)"],
    ['a non-null assertion', "value < 0 ? 'd'! : 'r'"],
    ['an angle-bracket cast', "value < 0 ? <const>'d' : 'r'"],
    ['a template literal', "value < 0 ? `d` : `r`"],
  ])('fires once on a ternary that gives the type, outside type.ts: %s', async (_case, expression) => {
    const code = `declare const value: number;\nexport const tipo = ${expression};`;
    const hits = async (path: string) => (await localRules(code, path)).filter((rule) => rule === 'local/no-type-sign-ternary');
    expect(await hits(COMMAND)).toEqual(['local/no-type-sign-ternary']);
    expect(await hits(TYPE)).toEqual([]);
  });

  test('does not fire on a ternary with only one of the types, or on typeForSign()', async () => {
    expect(await localRules("declare const value: number;\nexport const tipo = value < 0 ? 'd' : 't';", COMMAND)).toEqual([]);
    expect(await localRules("declare const value: number;\nexport const letter = value < 0 ? `d${value}` : 'r';", COMMAND)).toEqual([]);
    expect(await localRules("import { typeForSign } from './type.js';\nexport const tipo = typeForSign(0);", COMMAND)).toEqual([]);
  });

  test.each([
    // The two copies main carried at 0a49801 (#485).
    ['the normalize copy', "export const type = String(entry.tipo ?? 'd');"],
    ['the update copy', "declare function resolve(type: string): string;\nexport const type = resolve(entry.tipo ?? 'd');"],
    ['a logical or', "export const type = entry.tipo || 'd';"],
    ['a cast', "export const type = entry.tipo ?? ('d' as const);"],
    ['a template literal', 'export const type = entry.tipo ?? `d`;'],
    ['a ternary on the absence', "export const type = entry.tipo === undefined ? 'd' : entry.tipo;"],
    ['a ternary on the presence', "export const type = entry.tipo ? entry.tipo : 'd';"],
    ['a ternary on a variable', "const { tipo } = entry;\nexport const type = tipo ? tipo : 'd';"],
    ['a nested ternary', "export const type = entry.projection ? null : entry.tipo ? entry.tipo : 'd';"],
    ['a ternary of types after ??', "export const type = entry.tipo ?? (entry.projection ? 't' : 'd');"],
    ['a sign ternary after ??', "export const type = entry.tipo ?? (entry.projection ? 'd' : 'r');"],
    ['a ternary that keeps a value after ??', "export const type = entry.tipo ?? (entry.projection ? String(entry) : 'd');"],
    ['a nullish assignment', "entry.tipo ??= 'd';"],
    ['a logical or assignment', "entry.tipo ||= 'd';"],
    ['a parameter default', "export const read = (tipo = 'd'): string => tipo;"],
    ['a destructuring default', "export const { tipo = 'd' } = entry;"],
  ])('fires once on a default of expense, outside entry-type.ts: %s', async (_case, statement) => {
    const code = `declare const entry: { tipo?: string; projection: boolean };\n${statement}`;
    const hits = async (path: string) => (await localRules(code, path)).filter((rule) => rule === 'local/no-type-sign-ternary');
    expect(await hits(COMMAND)).toEqual(['local/no-type-sign-ternary']);
    expect(await hits('src/lib/entry-type.ts')).toEqual([]);
  });

  test.each([
    ['another default', "export const type = entry.tipo ?? 't';"],
    ['an and', "export const type = entry.projection && 'd';"],
    ['a plain assignment', "entry.tipo = 'd';"],
    ['a ternary that keeps no value', "export const type = entry.projection ? undefined : 'd';"],
    ['the owner', "import { typeOrExpense } from '../lib/entry-type.js';\nexport const type = typeOrExpense(entry.tipo);"],
  ])('does not fire without a default of expense: %s', async (_case, statement) => {
    expect(await localRules(`declare const entry: { tipo?: string; projection: boolean };\n${statement}`, COMMAND)).toEqual([]);
  });
});

describe('local/no-short-option-equals', () => {
  test('fires in bin/cli.ts when argv reaches parseAsync without preprocessing', async () => {
    expect(await localRules("declare const program: { parseAsync(argv: string[]): Promise<unknown> };\nconst argv: string[] = [];\nawait program.parseAsync(argv);", BIN)).toEqual(['local/no-short-option-equals']);
    expect(await localRules("declare const program: { parseAsync(argv: string[]): Promise<unknown> };\nawait program.parseAsync(process.argv);", BIN)).toEqual(['local/no-short-option-equals']);
  });

  test('does not fire when argv passes through preprocessShortOptions first', async () => {
    expect(await localRules("declare const program: { parseAsync(argv: string[]): Promise<unknown> };\ndeclare function preprocessShortOptions(argv: string[]): string[];\nawait program.parseAsync(preprocessShortOptions(process.argv));", BIN)).toEqual([]);
    expect(await localRules("declare const program: { parseAsync(argv: string[]): Promise<unknown> };\ndeclare function preprocessShortOptions(argv: string[]): string[];\nconst argv = preprocessShortOptions(process.argv);\nawait program.parseAsync(argv);", BIN)).toEqual([]);
  });
});
