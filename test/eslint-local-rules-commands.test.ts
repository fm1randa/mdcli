import { describe, expect, test } from 'bun:test';
import { ESLint } from 'eslint';

// Lints snippets with the repo's real eslint.config.js. The paths must be
// existing files: typed linting (projectService) rejects files outside the
// TS project, and lintText lints the given text instead of the file on disk.
const eslint = new ESLint({ cwd: `${import.meta.dir}/..` });

// Typed linting builds the TypeScript program on the first lintText call, which
// under the parallel test run takes longer than a single test's timeout. Warm it
// up before the tests so the cold start is not charged to the first one.
await eslint.lintText('export const answer = 42;\n', { filePath: 'src/lib/normalize.ts' });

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
  const declarations = "import type { Account, Category, TagsResponse } from '../types/index.js';\ndeclare const items: Account[];\ndeclare const categories: Category[];\ndeclare const tags: TagsResponse;\ndeclare const input: string;\ndeclare function sameName(a: string, b: string): boolean;\ndeclare function nameKey(a: string): string;\ndeclare function t(key: string, ...args: unknown[]): string;\ndeclare const logger: { info(message: string): void };";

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
    'a localeCompare sort': 'export const sorted = categories.toSorted((a, b) => a.nome.localeCompare(b.nome));',
    'a table row value': 'export const row = [String(items[0]?.id), items[0]?.nome ?? \'-\'];',
    // #395: an account type is a fixed meta list, not a registry record; accounts/create.ts dropped its disable.
    'a nome of another type': "declare const types: { id: number; nome: string }[];\nexport const type = types.find((x) => x.nome === input);",
    'two plain strings through sameName': "export const same = sameName('Moradia', input);",
  };
  for (const [name, code] of Object.entries(displays)) {
    test(`does not fire on ${name}`, async () => {
      expect(await localRules(`${declarations}\n${code}`, COMMAND)).toEqual([]);
    });
  }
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
