import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decideGate, exemptTitle, parseBodyExemption } from '../scripts/fails-on-main-exemption.js';
import { git } from '../scripts/git.js';
import { commitAll } from './git-repo.js';
import { run } from './run.js';

const ROOT = join(import.meta.dir, '..');
const SCRIPT = join(ROOT, 'scripts', 'new-tests-fail-on-main.ts');

function diffFor(path: string, lines: string[]): string {
  return [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, '@@ -1,9 +1,9 @@', ...lines].join('\n');
}

const SRC_CHANGE = diffFor('src/program.ts', ['-const value = 1;', '+const value = 2;']);

describe('exemptTitle', () => {
  test('exempts refactor, test and chore titles, with a scope and a breaking mark', () => {
    expect(exemptTitle('refactor: split module')).toBe('refactor');
    expect(exemptTitle('refactor(lib): split module')).toBe('refactor');
    expect(exemptTitle('test(ci): add the gate proof')).toBe('test');
    expect(exemptTitle('CHORE(deps)!: bump')).toBe('chore');
  });

  test('requires feat, fix and an unrecognized title', () => {
    for (const title of ['feat(ci): exempt', 'fix: correct a value', 'Update the gate', '']) {
      expect(exemptTitle(title)).toBeUndefined();
    }
  });
});

describe('parseBodyExemption', () => {
  test('accepts a reason after a dash or a colon', () => {
    expect(parseBodyExemption('texto\nFails-on-main: isento — refactor puro')).toEqual({
      kind: 'valid',
      reason: 'refactor puro',
    });
    expect(parseBodyExemption('Fails-on-main: isento: sem mudança de comportamento')).toEqual({
      kind: 'valid',
      reason: 'sem mudança de comportamento',
    });
  });

  test('treats a marker without a reason as an invalid exemption', () => {
    expect(parseBodyExemption('Fails-on-main: isento')).toEqual({ kind: 'missing-reason' });
    expect(parseBodyExemption('Fails-on-main: isento —   ')).toEqual({ kind: 'missing-reason' });
  });

  test('ignores a marker inside an HTML comment and a body without one', () => {
    // The PR template arrives as HTML comments; an exemption hidden there is
    // not visible to the reviewer, so it does not count.
    expect(parseBodyExemption('<!-- Fails-on-main: isento — motivo -->')).toEqual({ kind: 'none' });
    expect(parseBodyExemption('## Problema\nnada aqui')).toEqual({ kind: 'none' });
  });
});

describe('decideGate', () => {
  test('does not require the gate when product code did not change', () => {
    expect(decideGate(false, 'feat: change behavior', '', SRC_CHANGE)).toEqual({ kind: 'not-required' });
  });

  test('exempts a behavior-preserving title', () => {
    expect(decideGate(true, 'refactor: split module', '', SRC_CHANGE)).toEqual({
      kind: 'exempt',
      source: 'title',
      reason: 'the title declares `refactor`, a behavior-preserving change',
    });
  });

  test('accepts a reason declared in the body for a fix PR', () => {
    expect(decideGate(true, 'fix: correct a value', 'Fails-on-main: isento — refactor puro', SRC_CHANGE)).toEqual({
      kind: 'exempt',
      source: 'body',
      reason: 'refactor puro',
    });
  });

  test('keeps a fix PR that declares no exemption required', () => {
    expect(decideGate(true, 'fix: correct a value', '## Problema', SRC_CHANGE)).toEqual({ kind: 'required', titleRefusals: [] });
    expect(decideGate(true, 'feat(ci): add a gate', '', SRC_CHANGE)).toEqual({ kind: 'required', titleRefusals: [] });
  });

  test('rejects a declared exemption without a reason', () => {
    expect(decideGate(true, 'fix: correct a value', 'Fails-on-main: isento', SRC_CHANGE)).toEqual({
      kind: 'invalid-exemption',
      reason: 'the body declares `Fails-on-main: isento` without a reason; add one after `—` or `:`',
    });
  });
});

describe('a title the diff denies (#481)', () => {
  const CATALOG = 'the diff changes the text catalog (src/lib/i18n/catalog/)';

  /** Why the gate stays required under a `refactor` title when the test files change this way. */
  function refusals(...testDiffs: string[]): unknown {
    const decision = decideGate(true, 'refactor: split module', '', [SRC_CHANGE, ...testDiffs].join('\n'));
    return decision.kind === 'required' ? decision.titleRefusals : decision.kind;
  }

  test('keeps the #434 chore required: it changed the text catalog', async () => {
    const diff = await git(['show', '--format=', '--no-renames', 'd73b66e'], ROOT);
    const decision = decideGate(true, 'chore: miúdos da varredura de 09/12', 'Closes #432', diff);
    expect(decision).toMatchObject({ kind: 'required' });
    expect(JSON.stringify(decision)).toContain(CATALOG);
  });

  test('keeps the #438 chore required: it removed a test', async () => {
    const diff = await git(['show', '--format=', '--no-renames', '66baf4e'], ROOT);
    const title = 'chore: drop the legacy card-future wrapper and narrow two casts';
    expect(decideGate(true, title, '', diff)).toEqual({
      kind: 'required',
      titleRefusals: ['the diff removes tests: "still accepts the legacy { parcelas } wrapper"'],
    });
    expect(decideGate(true, title, 'Fails-on-main: isento — só um mock antigo usava', diff)).toEqual({
      kind: 'exempt',
      source: 'body',
      reason: 'só um mock antigo usava',
    });
  });

  test('a comment in the catalog does not deny the title', () => {
    const catalog = 'src/lib/i18n/catalog/en/cards.ts';
    expect(refusals(diffFor(catalog, ['-// old', '+// new']))).toBe('exempt');
    expect(refusals(diffFor(catalog, ["-  a: 'old',", "+  a: 'new',"]))).toEqual([CATALOG]);
  });

  test('a removed, renamed or newly skipped test denies the title, in every declaration form', () => {
    const removed = ['the diff removes tests: "a (b), c"'];
    for (const lines of [
      ["-test('a (b), c', () => {"],
      ['-  it(`a (b), c`, async () => {'],
      ['-test.concurrent("a (b), c", () => {'],
      ['-  test(', "-    'a (b), c',", '-    () => {'],
      ["-  test.each([1, 2])('a (b), c', (n) => {"],
      ["-  ])('a (b), c', (n) => {"],
      ["-test('a (b), c', () => {", "+test('renamed', () => {"],
      ["-test('a (b), c', () => {", "+test.skip('a (b), c', () => {"],
      ["-test('a (b), c', () => {", "+// test('a (b), c', () => {"],
    ]) {
      expect(refusals(diffFor('test/a.test.ts', lines))).toEqual(removed);
    }
  });

  test('a test that moves, changes its body or was already skipped keeps the title, unless a copy is lost', () => {
    const gone = diffFor('test/a.test.ts', ["-test('a', () => {"]);
    const back = diffFor('test/b.test.ts', ["+  test('a', async () => {"]);
    expect(refusals(gone, back)).toBe('exempt');
    expect(refusals(gone, gone, back)).toEqual(['the diff removes tests: "a"']);
    expect(refusals(diffFor('test/a.test.ts', ['-  expect(1).toBe(1);', "-test.skip('a', () => {"]))).toBe('exempt');
    expect(refusals(diffFor('test/helpers.ts', ["-test('a', () => {"]))).toBe('exempt');
  });
});

/** A temp repo whose head changes src/, with an optional test file that passes on both trees. */
async function tempRepo(withTest: boolean): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'mdcli-fails-on-main-exemption-'));
  await git(['init', '-q'], root);
  mkdirSync(join(root, 'src'), { recursive: true });
  mkdirSync(join(root, 'node_modules'), { recursive: true });
  writeFileSync(join(root, 'bunfig.toml'), '');
  writeFileSync(join(root, 'src', 'program.ts'), 'export const value = 1;\n');
  if (withTest) {
    mkdirSync(join(root, 'test'), { recursive: true });
    writeFileSync(join(root, 'test', 'a.test.ts'), "import { test } from 'bun:test';\ntest('base', () => {});\n");
  }
  await commitAll(root, 'base');

  writeFileSync(join(root, 'src', 'program.ts'), 'export const value = 2;\n');
  if (withTest) {
    writeFileSync(
      join(root, 'test', 'a.test.ts'),
      "import { expect, test } from 'bun:test';\ntest('passes', () => { expect(1).toBe(1); });\n"
    );
  }
  await commitAll(root, 'head');
  return root;
}

interface GateRun {
  exitCode: number;
  stdout: string;
  stderr: string;
  summary: string;
}

async function runGate(root: string, env: Record<string, string>): Promise<GateRun> {
  const summary = join(root, 'summary.md');
  const { PR_TITLE: _title, PR_BODY: _body, GITHUB_STEP_SUMMARY: _summary, ...ambient } = process.env;
  const result = await run(['bun', SCRIPT, '--base', 'HEAD~1'], {
    cwd: root,
    env: { ...ambient, ...env, GITHUB_STEP_SUMMARY: summary },
  });
  return {
    exitCode: result.exitCode,
    stdout: result.stdout,
    stderr: result.stderr,
    summary: existsSync(summary) ? readFileSync(summary, 'utf8') : '',
  };
}

describe('fails-on-main exemption in CI', () => {
  test('a refactor title skips the gate and says why in the summary', async () => {
    const root = await tempRepo(false);
    try {
      const gate = await runGate(root, { PR_TITLE: 'refactor: extract helper' });
      expect(gate.exitCode).toBe(0);
      expect(gate.stdout).toContain('exempt (title)');
      expect(gate.summary).toContain('## fails-on-main: exempt');
      expect(gate.summary).toContain('`refactor`');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('a reason declared in the body exempts a fix PR', async () => {
    const root = await tempRepo(false);
    try {
      const gate = await runGate(root, {
        PR_TITLE: 'fix: correct a value',
        PR_BODY: 'Fails-on-main: isento — refactor puro',
      });
      expect(gate.exitCode).toBe(0);
      expect(gate.stdout).toContain('exempt (body)');
      expect(gate.summary).toContain('declared in the PR body: refactor puro');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('a declared exemption without a reason fails and stays visible', async () => {
    const root = await tempRepo(false);
    try {
      const gate = await runGate(root, { PR_TITLE: 'fix: correct a value', PR_BODY: 'Fails-on-main: isento' });
      expect(gate.exitCode).toBe(1);
      expect(gate.stderr).toContain('without a reason');
      expect(gate.summary).toContain('## fails-on-main: invalid exemption');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('a chore that deletes a test file fails, even with no test left to run, until the body gives a reason (#481)', async () => {
    const root = await tempRepo(true);
    try {
      await git(['rm', '-q', 'test/a.test.ts'], root);
      writeFileSync(join(root, 'src', 'program.ts'), 'export const value = 3;\n');
      await commitAll(root, 'delete the test');

      const gate = await runGate(root, { PR_TITLE: 'chore: drop a dead path' });
      expect(gate.exitCode).toBe(1);
      expect(gate.stderr).toContain('the title does not exempt this PR: the diff removes tests: "passes"');
      expect(gate.stderr).toContain('Fails-on-main: isento — <motivo>');

      const excused = await runGate(root, {
        PR_TITLE: 'chore: drop a dead path',
        PR_BODY: 'Fails-on-main: isento — caminho morto',
      });
      expect(excused.exitCode).toBe(0);
      expect(excused.stdout).toContain('exempt (body)');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('a fix PR with a test that passes on main stays rejected', async () => {
    const root = await tempRepo(true);
    try {
      const gate = await runGate(root, { PR_TITLE: 'fix: correct a value' });
      expect(gate.exitCode).toBe(1);
      expect(gate.stderr).toContain('test/a.test.ts PASSED against HEAD~1');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
