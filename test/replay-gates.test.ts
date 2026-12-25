import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { git } from '../scripts/git.js';
import { readCommits, replayGates, type Gate } from '../scripts/replay-gates.js';
import { commitAll } from './git-repo.js';
import { run } from './run.js';
import { defined } from './defined.js';

const script = join(import.meta.dir, '..', 'scripts', 'replay-gates.ts');

async function commit(root: string, message: string, files: Record<string, string>): Promise<string> {
  for (const [path, content] of Object.entries(files)) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return commitAll(root, message);
}

interface Commits {
  risky: string;
  comment: string;
  docs: string;
}

async function withRepo(callback: (root: string, commits: Commits) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'mdcli-replay-gates-'));
  try {
    await git(['init', '-q'], root);
    // The risk gate derives the write functions from the API client (#348).
    await commit(root, 'base', {
      'src/lib/api.ts': 'export const value = 1;\n',
      'src/lib/api/entries.ts': "export const createEntry = (p: unknown) => request('POST', '/v1/lancamentos', p);\n",
      'AGENTS.md': 'base\n',
    });
    const risky = await commit(root, 'feat(entries): change a write', {
      'src/lib/api.ts': 'export const value = 1;\ncreateEntry(payload);\n',
    });
    const comment = await commit(root, 'chore: only a comment', {
      'src/lib/api.ts': 'export const value = 1;\ncreateEntry(payload);\n// note\n',
    });
    const docs = await commit(root, 'docs: note', { 'AGENTS.md': 'base\nnote\n' });
    await callback(root, { risky, comment, docs });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('replayGates', () => {
  test('replays every registered gate against each commit and its own parent', async () => {
    await withRepo(async (root, shas) => {
      const report = replayGates(await readCommits('HEAD', 3, root));
      expect(report.commits.map((replay) => replay.sha)).toEqual([shas.docs, shas.comment, shas.risky]);

      const bySha = new Map(report.commits.map((replay) => [replay.sha, replay]));
      const verdicts = (sha: string): Record<string, boolean> =>
        Object.fromEntries(defined(bySha.get(sha), sha).decisions.map((decision) => [decision.gate, decision.fired]));

      expect(verdicts(shas.risky)).toEqual({ risk: true, 'fails-on-main': true, prova: true, docs: false });
      expect(verdicts(shas.comment)).toEqual({ risk: false, 'fails-on-main': false, prova: false, docs: false });
      expect(verdicts(shas.docs)).toEqual({ risk: false, 'fails-on-main': false, prova: false, docs: false });

      const riskyDetail = defined(
        defined(bySha.get(shas.risky), 'the risky commit').decisions.find((decision) => decision.gate === 'risk'),
        'the risk decision'
      ).detail;
      expect(riskyDetail).toContain('src/lib/api.ts (write): data write behavior changed');
      expect(report.fired).toBe(3);
      expect(report.skipped).toBe(9);
    });
  });

  test('surfaces a gate that fires on a behavior-preserving commit', async () => {
    const srcTouch: Gate = {
      name: 'src-touch',
      decide(commit) {
        const fired = commit.subject.startsWith('chore:') && commit.nameStatus.includes('src/');
        return { gate: 'src-touch', fired, detail: fired ? 'touches src/' : 'does not touch src/' };
      },
    };

    await withRepo(async (root, shas) => {
      const report = replayGates(await readCommits('HEAD', 2, root), [srcTouch]);
      const comment = defined(report.commits.find((replay) => replay.sha === shas.comment), 'the comment commit');
      expect(comment.decisions).toEqual([{ gate: 'src-touch', fired: true, detail: 'touches src/' }]);
      expect(report.fired).toBe(1);
      expect(report.skipped).toBe(1);
    });
  });

  test('keeps the write surface of a commit whose parent still called the API', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mdcli-replay-gates-'));
    try {
      await git(['init', '-q'], root);
      await commit(root, 'base', {
        'src/commands/budget-write.ts': [
          "import { apiPost } from '../lib/api.js';",
          '',
          'apiPost("/v1/metas/orcamento", payload);',
          '',
        ].join('\n'),
      });
      const write = await commit(root, 'feat(budget): check every month', {
        'src/commands/budget-write.ts': [
          "import { apiPost } from '../lib/api.js';",
          '',
          'for (const month of months) check(month);',
          'apiPost("/v1/metas/orcamento", payload);',
          '',
        ].join('\n'),
      });
      await commit(root, 'refactor(budget): move the write out', {
        'src/commands/budget-write.ts': 'export const value = 1;\n',
      });

      const report = replayGates(await readCommits('HEAD', 3, root));
      const decision = defined(
        defined(report.commits.find((replay) => replay.sha === write), 'the write commit').decisions.find(
          (candidate) => candidate.gate === 'risk'
        ),
        'the risk decision'
      );
      expect(decision.fired).toBe(true);
      expect(decision.detail).toContain('src/commands/budget-write.ts (write)');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('replay-gates CLI', () => {
  test('names the accepted mutant a merged body does not list (JAR-050)', async () => {
    await withRepo(async (root) => {
      const code = '// equivalent-mutant boundary -- same max\nexport const max = (a, b) => (a > b ? a : b);\n';
      const entry = (path: string): string => `${path}:2 [boundary] a > b → a >= b (same max)`;
      const blast = '## Raio de impacto\n\nSó a regra nova.';
      await commit(root, `chore: hide a mutant\n\n${blast}`, { 'eslint-rules/x.js': code });
      await commit(root, `chore: list a mutant\n\n${blast}\n\n- ${entry('eslint-rules/y.js')}`, { 'eslint-rules/y.js': code });
      const { stdout } = await run(['bun', script, '--commits', '2', '--gate', 'prova', '--rev', 'HEAD'], { cwd: root });
      const verdicts = stdout.split('\n').filter((line) => line.startsWith('  prova: '));
      expect(verdicts).toEqual([
        '  prova: FIRED (required: the body fills what the diff needs)',
        `  prova: FIRED (required and missing the accepted mutant ${entry('eslint-rules/x.js')})`,
      ]);
    });
  });

  test('lists firings and skips for the chosen gate without writing to the repository', async () => {
    await withRepo(async (root, shas) => {
      const before = await git(['status', '--porcelain'], root);
      const result = await run(['bun', script, '--rev', 'HEAD', '--commits', '3', '--gate', 'risk'], {
        cwd: root,
      });
      const output = result.stdout;

      expect(result.exitCode).toBe(0);
      expect(output).toContain('replay-gates: 3 commits from HEAD');
      expect(output).toContain(`${shas.risky.slice(0, 7)} feat(entries): change a write`);
      expect(output).toContain('risk: FIRED (src/lib/api.ts (write): data write behavior changed)');
      expect(output).toContain('risk: skipped (safe:');
      expect(output).not.toContain('fails-on-main:');
      expect(output).toContain('replay-gates: 1 fired, 2 skipped');
      expect(await git(['status', '--porcelain'], root)).toBe(before);
    });
  });

  test('rejects an unknown gate and names the registry', async () => {
    await withRepo(async (root) => {
      const result = await run(['bun', script, '--rev', 'HEAD', '--gate', 'nope'], {
        cwd: root,
      });

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain('unknown gate: nope (known: risk, fails-on-main, prova, docs)');
    });
  });
});
