import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { git } from '../scripts/git.js';
import { commitAll } from './git-repo.js';
import { run, type RunResult } from './run.js';

const SCRIPT = join(import.meta.dir, '..', 'scripts', 'mutants.ts');
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

// The check of the import plan's search window as #408 merged it. `>` → `>=`
// refuses a one-day window, and lived on main until #431 tested one.
const WINDOW = `export function isWindow(from: string | null, to: string | null): boolean {
  if (from !== null && to !== null && from > to) return false;
  return true;
}
`;
const CLI = `import { isWindow } from '../src/window.js';
const [from, to] = process.argv.slice(2).map((side) => (side === '-' ? null : side));
console.log(isWindow(from, to) ? 'accepted' : 'refused');
`;

/** A test that drives the CLI in a child process, as this suite does. */
function cliTest(cases: [string, string, string][]): string {
  return `import { expect, test } from 'bun:test';
for (const [from, to, answer] of ${JSON.stringify(cases)}) {
  test(from + ' to ' + to, async () => {
    const child = Bun.spawn(['bun', import.meta.dir + '/../bin/cli.ts', from, to], { stdout: 'pipe' });
    expect((await new Response(child.stdout).text()).trim()).toBe(answer);
  });
}
`;
}

const BEFORE_431: [string, string, string][] = [
  ['2026-12-01', '2026-12-09', 'accepted'],
  ['2026-12-09', '2026-12-01', 'refused'],
  ['-', '2026-12-01', 'accepted'],
  ['2026-12-01', '-', 'accepted'],
];
const ONE_DAY: [string, string, string] = ['2026-12-09', '2026-12-09', 'accepted'];

/** A repository whose HEAD adds `files` to a base that has only the CLI. */
async function repo(files: Record<string, string>): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'mdcli-mutants-test-'));
  roots.push(root);
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  await git(['init', '-q', '-b', 'main'], root);
  write('bin/cli.ts', CLI);
  await commitAll(root, 'base');
  for (const [path, text] of Object.entries(files)) write(path, text);
  await commitAll(root, 'head');
  return root;
}

function mutants(root: string, ...flags: string[]): Promise<RunResult> {
  return run([process.execPath, SCRIPT, '--base', 'HEAD~1', ...flags], { cwd: root, env: process.env });
}

describe('mutants', () => {
  test('fails on the mutant #408 left alive and names it', async () => {
    const root = await repo({ 'src/window.ts': WINDOW, 'test/window.test.ts': cliTest(BEFORE_431) });
    const result = await mutants(root);
    expect(result.stderr).toContain('SURVIVED src/window.ts:2 [boundary] from > to → from >= to (1 test file(s) reach it and pass)');
    expect(result.stdout).toContain('1 survived, 0 not evaluated');
    expect(result.exitCode).toBe(1);
    expect((await git(['worktree', 'list'], root)).trim().split('\n')).toHaveLength(1);
    expect(await git(['status', '--porcelain'], root)).toBe('');
  });

  test('passes with the test #431 added', async () => {
    const root = await repo({ 'src/window.ts': WINDOW, 'test/window.test.ts': cliTest([...BEFORE_431, ONE_DAY]) });
    const result = await mutants(root);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('0 survived, 0 not evaluated');
    expect(result.exitCode).toBe(0);
  });

  test('reads uncommitted edits and passes over an accepted mutant, showing its reason', async () => {
    const root = await repo({ 'src/window.ts': WINDOW, 'test/window.test.ts': cliTest(BEFORE_431) });
    writeFileSync(
      join(root, 'src/window.ts'),
      WINDOW.replace('  if', '  // equivalent-mutant boundary -- the caller never sends one day\n  if')
    );
    const result = await mutants(root);
    expect(result.stdout).toContain('accepted as equivalent: src/window.ts:3 [boundary] from > to → from >= to (the caller never sends one day)');
    expect(result.stdout).toContain('copy each accepted line above into the PR body');
    expect(result.exitCode).toBe(0);
  });

  test('fails on a changed line no test reaches', async () => {
    const root = await repo({ 'src/window.ts': WINDOW });
    const result = await mutants(root);
    expect(result.stderr).toContain('[boundary] from > to → from >= to (no test reaches it)');
    expect(result.exitCode).toBe(1);
  });

  test('stops at the budget, names what it did not evaluate and does not fail for it', async () => {
    const slow = "import { test } from 'bun:test';\nimport '../src/window.js';\ntest('slow', () => Bun.sleep(15_000));\n";
    const root = await repo({ 'src/window.ts': WINDOW, 'test/window.test.ts': slow });
    const result = await mutants(root, '--budget', '1');
    expect(result.stdout).toContain('not evaluated within 1 s: src/window.ts:2 [boundary] from > to → from >= to');
    expect(result.stdout).toContain('0 killed, 0 survived');
    expect(result.exitCode).toBe(0);
    expect((await git(['worktree', 'list'], root)).trim().split('\n')).toHaveLength(1);
  });

  test('ignores a diff outside src/ and eslint-rules/', async () => {
    const root = await repo({ 'scripts/x.ts': 'export const ok = (a: number): boolean => a > 1;\n' });
    const result = await mutants(root);
    expect(result.stdout).toContain('nothing to mutate');
    expect(result.exitCode).toBe(0);
  });
});
