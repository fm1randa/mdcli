import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_BASE,
  WORKING_TREE,
  diffAgainst,
  git,
  gitBytes,
  gitQuiet,
  parseBase,
  parseRevisionFlag,
  parseValueFlag,
  parseValueFlags,
  revisionExists,
  spawn,
} from '../scripts/git.js';
import { commitAll } from './git-repo.js';
import { run as runChild } from './run.js';
import { QUIET_WINDOW_MS } from './timeouts.js';

async function withRepo(run: (repo: string) => Promise<void> | void): Promise<void> {
  const repo = mkdtempSync(join(tmpdir(), 'mdcli-git-owner-'));
  try {
    await git(['init', '-q', '-b', 'main'], repo);
    await run(repo);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

describe('scripts/git.ts', () => {
  // Without core.quotepath=false git prints "\303\247" for "ç", and a gate that
  // matches paths by name (risk, prova, the corpus) misses the file.
  test('lists a non-ASCII path as written, for every caller', async () => {
    await withRepo(async (repo) => {
      writeFileSync(join(repo, 'ação.ts'), 'export {};\n');
      await git(['add', 'ação.ts'], repo);
      expect(await git(['ls-files'], repo)).toBe('ação.ts\n');
      expect(await git(['diff', '--cached', '--name-only'], repo)).toBe('ação.ts\n');
    });
  });

  test("throws git's own stderr with the command and the directory", async () => {
    await withRepo(async (repo) => {
      await expect(gitBytes(['rev-parse', '--verify', 'no-such-ref'], repo)).rejects.toThrow(
        `git rev-parse --verify no-such-ref failed in ${repo}: fatal: Needed a single revision`
      );
    });
  });

  test('reports an unborn HEAD as a missing revision instead of throwing', async () => {
    await withRepo(async (repo) => {
      expect(await revisionExists('HEAD', repo)).toBe(false);
      expect(await gitQuiet(['rev-parse', '--verify', '--quiet', 'HEAD'], repo)).toBeUndefined();
      await git(['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-q', '--allow-empty', '-m', 'first'], repo);
      expect(await revisionExists('HEAD', repo)).toBe(true);
    });
  });

  test('takes --base out of argv and leaves the other flags in order', () => {
    expect(parseBase(['--diff', 'a.diff', '--base', 'HEAD~2', '--body-file', 'b.md'])).toEqual({
      base: 'HEAD~2',
      rest: ['--diff', 'a.diff', '--body-file', 'b.md'],
    });
    expect(parseBase(['--head', 'HEAD'])).toEqual({ base: DEFAULT_BASE, rest: ['--head', 'HEAD'] });
  });

  test('refuses a --base without a revision instead of falling back to origin/main', () => {
    expect(() => parseBase(['--base'])).toThrow('--base needs a revision');
    expect(() => parseBase(['--base', '--head', 'HEAD'])).toThrow('--base needs a revision');
  });

  test('diffs what the branch changed since it left the base, not what the base gained since', async () => {
    await withRepo(async (repo) => {
      writeFileSync(join(repo, 'a.ts'), 'export const a = 1;\n');
      const base = await commitAll(repo, 'base');
      await git(['checkout', '-q', '-b', 'feature'], repo);
      writeFileSync(join(repo, 'ação.ts'), 'export {};\n');
      await commitAll(repo, 'feature');
      await git(['checkout', '-q', 'main'], repo);
      writeFileSync(join(repo, 'main-only.ts'), 'export {};\n');
      await commitAll(repo, 'main moves on');

      expect(await diffAgainst('main', { head: 'feature', flags: ['--name-only'], cwd: repo })).toBe('ação.ts\n');
      expect(await diffAgainst(base, { head: 'feature', flags: ['--name-only'], paths: ['a.ts'], cwd: repo })).toBe('');
    });
  });

  test('takes --head out of argv and refuses one without a revision or followed by a flag', () => {
    expect(parseRevisionFlag(['--base', 'main', '--head', 'feature'], '--head')).toEqual({
      value: 'feature',
      rest: ['--base', 'main'],
    });
    expect(parseRevisionFlag(['--base', 'main'], '--head')).toEqual({ value: undefined, rest: ['--base', 'main'] });
    expect(() => parseRevisionFlag(['--head'], '--head')).toThrow('--head needs a revision');
    expect(() => parseRevisionFlag(['--head', '-x'], '--head')).toThrow('--head needs a revision');
  });

  test('takes every value of a repeatable flag and refuses a missing or flag-like one by its name', () => {
    expect(parseValueFlags(['--gate', 'risco', '--json', '--gate', 'prova'], '--gate', 'a name')).toEqual({
      values: ['risco', 'prova'],
      rest: ['--json'],
    });
    expect(parseValueFlag(['--pr', '1', '--pr', '2'], '--pr', 'a number')).toEqual({ value: '2', rest: [] });
    expect(() => parseValueFlags(['--gate'], '--gate', 'a name')).toThrow('--gate needs a name');
    expect(() => parseValueFlag(['--running', '--package-manager', 'bun@1.4.2'], '--running', 'a version')).toThrow(
      '--running needs a version'
    );
  });

  // check-eslint-disables used to diff `base` against the files on disk with
  // two dots, so a branch behind main saw main's own changes as its own (#286).
  test('diffs the working tree from the merge base, uncommitted edits included', async () => {
    await withRepo(async (repo) => {
      writeFileSync(join(repo, 'a.ts'), 'export const a = 1;\n');
      await commitAll(repo, 'base');
      await git(['checkout', '-q', '-b', 'feature'], repo);
      await git(['checkout', '-q', 'main'], repo);
      writeFileSync(join(repo, 'main-only.ts'), 'export {};\n');
      await commitAll(repo, 'main moves on');
      await git(['checkout', '-q', 'feature'], repo);
      writeFileSync(join(repo, 'a.ts'), 'export const a = 2;\n');

      expect(await diffAgainst('main', { head: WORKING_TREE, flags: ['--name-only'], cwd: repo })).toBe('a.ts\n');
    });
  });

  // private-terms feeds git cat-file --batch every blob id on stdin and reads
  // the blobs back as raw bytes.
  test('feeds stdin to the child and keeps its output as bytes', async () => {
    const result = await spawn(['cat'], { stdin: Buffer.from([0x61, 0x00, 0xff, 0x0a]) });
    expect(result.exitCode).toBe(0);
    expect([...result.stdout]).toEqual([0x61, 0x00, 0xff, 0x0a]);
  });

  // A mutant that loops forever hangs a grandchild (#493). The grandchild
  // holds the output pipe, so spawn only returns once it is dead too.
  test('a signal ends the processes the child started, on abort and on exit', async () => {
    const controller = new AbortController();
    const running = spawn(['sh', '-c', 'sleep 600 & echo started; wait'], { signal: controller.signal });
    const left = await spawn(['sh', '-c', 'sleep 600 & echo left'], { signal: controller.signal });
    expect(left).toMatchObject({ exitCode: 0, stdout: Buffer.from('left\n') });
    await Bun.sleep(QUIET_WINDOW_MS);
    controller.abort();
    const aborted = await running;
    expect(aborted.exitCode).not.toBe(0);
    expect(aborted.stdout.toString()).toBe('started\n');
  });
});

// verify.sh used to repeat `origin/main || main || skip` in each gate step,
// apart from DEFAULT_BASE (#286); now it asks scripts/git.ts.
describe('bun scripts/git.ts --print-base', () => {
  const script = join(import.meta.dir, '..', 'scripts', 'git.ts');
  const printBase = async (repo: string) => (await runChild([process.execPath, script, '--print-base'], { cwd: repo })).stdout;

  test('prints origin/main, then main, then nothing for the shell to skip on', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'mdcli-print-base-'));
    try {
      await git(['init', '-q', '-b', 'trunk'], repo);
      expect(await printBase(repo)).toBe('\n');
      await commitAll(repo, 'first', '--allow-empty');
      await git(['branch', 'main'], repo);
      expect(await printBase(repo)).toBe('main\n');
      await git(['update-ref', 'refs/remotes/origin/main', 'HEAD'], repo);
      expect(await printBase(repo)).toBe('origin/main\n');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  test('refuses any other command', async () => {
    const run = await runChild([process.execPath, script], { cwd: join(import.meta.dir, '..') });
    expect(run.exitCode).toBe(2);
    expect(run.stderr).toContain('usage: bun scripts/git.ts --print-base');
  });
});

// Each gate used to read `argv[++index] ?? options.base`, so `--base` with its
// value missing (an unset variable in CI) ran the gate against origin/main.
describe('a gate given --base without a revision', () => {
  const root = join(import.meta.dir, '..');
  const gates = ['risk', 'prova', 'new-tests-fail-on-main', 'check-eslint-disables', 'check-private-messages', 'private-terms-corpus'];
  for (const gate of gates) {
    test(`${gate} fails and names the missing revision`, async () => {
      const run = await runChild([process.execPath, join(root, 'scripts', `${gate}.ts`), '--base'], { cwd: root });
      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain('--base needs a revision');
    });
  }

  // Both --head parsers read `--head -x` as a revision (#286).
  for (const gate of ['check-eslint-disables', 'private-terms-corpus']) {
    test(`${gate} refuses --head followed by another flag`, async () => {
      const run = await runChild([process.execPath, join(root, 'scripts', `${gate}.ts`), '--head', '-x'], { cwd: root });
      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain('--head needs a revision');
    });
  }
});
