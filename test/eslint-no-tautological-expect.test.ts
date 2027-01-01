import { describe, expect, test } from 'bun:test';
import { warmEslint } from './eslint-shared.js';

// Lints snippets with the repo's real eslint.config.js, as eslint-local-rules.test.ts
// does; this rule has its own file to keep both under the max-lines limit.
const eslint = await warmEslint();

async function localRules(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(`${code}\n`, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId?.startsWith('local/') ? [m.ruleId] : []));
}

describe('local/no-tautological-expect', () => {
  const TEST_FILE = 'test/catalog-keys.test.ts';

  test('fires on a literal compared to itself', async () => {
    expect(await localRules("test('x', () => { expect(true).toBe(true); });", TEST_FILE)).toEqual(['local/no-tautological-expect']);
    expect(await localRules("test('x', () => { expect('a').toEqual('a'); });", TEST_FILE)).toEqual(['local/no-tautological-expect']);
    expect(await localRules("test('x', () => { expect(1).toStrictEqual(1); });", TEST_FILE)).toEqual(['local/no-tautological-expect']);
  });

  test('fires on an assertion over the text of a src/ or bin/ file', async () => {
    // The form #152 used before the fix: read the file, then assert a name in it.
    const readThenAssert = "const source = await Bun.file('bin/cli.ts').text();\ntest('x', () => { expect(source).toContain('preprocessShortOptions'); });";
    expect(await localRules(readThenAssert, TEST_FILE)).toEqual(['local/no-tautological-expect']);
    expect(await localRules("test('x', async () => { expect(await Bun.file('src/program.ts').text()).toContain('x'); });", TEST_FILE)).toEqual(['local/no-tautological-expect']);
    expect(await localRules("const source = readFileSync('src/lib/api.ts', 'utf8');\ntest('x', () => { expect(source.slice(0, 10)).toContain('x'); });", TEST_FILE)).toEqual(['local/no-tautological-expect']);
  });

  test('fires on the spawn probe filename', async () => {
    expect(await localRules("test('probe', () => { expect(true).toBe(true); });", 'test/probes/sync-spawn.ts')).toEqual(['local/no-tautological-expect']);
  });

  test('does not fire on a real assertion, a different literal, or a non-src read', async () => {
    expect(await localRules("test('x', () => { expect(actual).toBe(true); });", TEST_FILE)).toEqual([]);
    expect(await localRules("test('x', () => { expect('a').toBe('b'); });", TEST_FILE)).toEqual([]);
    expect(await localRules("const fixture = readFileSync('test/fixtures.ts', 'utf8');\ntest('x', () => { expect(fixture).toContain('x'); });", TEST_FILE)).toEqual([]);
  });

  // JAR-069: the rule read the names, so an alias passed and a homonym was reported.
  test('fires on expect and on a file read under any alias', async () => {
    const assertion = "test('x', () => { expect(source).toContain('x'); });";
    const aliases = [
      "import { expect as verify } from 'bun:test';\ntest('x', () => { verify(true).toBe(true); });",
      "const { expect: verify } = globalThis;\ntest('x', () => { verify(true).not.toBe(true); });",
      "const check = expect;\ntest('x', () => { check(true)['not']['toBe'](true); });",
      `import { readFileSync as read } from 'node:fs';\nconst source = read('src/lib/api.ts', 'utf8');\n${assertion}`,
      `import * as fs from 'fs';\nconst source = fs.readFileSync('src/lib/api.ts', 'utf8');\n${assertion}`,
      `import fs from 'node:fs';\nconst source = await fs.promises.readFile('src/lib/api.ts', 'utf8');\n${assertion}`,
      `import { readFile } from 'node:fs/promises';\nimport * as path from 'node:path';\nconst source = await readFile(path.join('root', 'src/lib/api.ts'), 'utf8');\n${assertion}`,
      `import { file } from 'bun';\nconst source = await file('bin/cli.ts').text();\n${assertion}`,
      `const { file: open } = Bun;\nconst source = await open('bin/cli.ts')['text']();\n${assertion}`,
      `const text = readFileSync('src/lib/api.ts', 'utf8');\nconst source = text;\n${assertion}`,
      "test('x', async () => { const text = Bun.file('bin/cli.ts').text(); const source = await text; expect(`${1}${source}`).toContain('x'); });",
    ];
    for (const code of aliases) expect({ code, hits: await localRules(code, TEST_FILE) }).toEqual({ code, hits: ['local/no-tautological-expect'] });
  });

  test('does not fire on another function of the same name, another variable, or what a call makes of the text', async () => {
    const others = [
      "import { expect } from './helpers.js';\ntest('x', () => { expect(true).toBe(true); });",
      "const readFileSync = (path: string): string => path;\ntest('x', () => { expect(readFileSync('src/a.ts')).toContain('x'); });",
      "const join = (...parts: string[]): string => parts.length.toString();\ntest('x', () => { expect(readFileSync(join('src/a.ts'))).toContain('x'); });",
      "const Bun = { file: (path: string) => ({ text: () => path }) };\ntest('x', () => { expect(Bun.file('src/a.ts').text()).toContain('x'); });",
      "test('x', () => { { const source = readFileSync('src/a.ts', 'utf8'); run(source); } const source = run('a'); expect(source).toContain('x'); });",
      "const source = readFileSync('src/a.ts', 'utf8');\nconst result = run(source);\ntest('x', () => { expect(result).toContain('x'); });",
      "const { length } = readFileSync('src/a.ts', 'utf8');\ntest('x', () => { expect(length).toBe(1); });",
      "test('x', () => { expect(Bun.file('src/a.ts').size).toBe(1); });",
      "test('x', async () => { expect(await Bun.file('src/a.ts').exists()).toBe(true); });",
      "test('x', () => { expect(run('src/a.ts').text()).toBe('x'); });",
      "const a: string = b;\nconst b: string = a;\ntest('x', () => { expect(a).toBe('x'); });",
    ];
    for (const code of others) expect({ code, hits: await localRules(code, TEST_FILE) }).toEqual({ code, hits: [] });
  });
});
