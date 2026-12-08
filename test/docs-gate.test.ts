import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { decideDocs, parseDocsExemption } from '../scripts/docs-gate.js';
import { diffAgainst, git } from '../scripts/git.js';
import { commitAll } from './git-repo.js';
import { run } from './run.js';

const CATALOG = 'src/lib/i18n/catalog/pt-BR/resources.ts';

function diffFor(path: string, removed: string, added: string): string {
  return [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, '@@ -1 +1 @@', `-${removed}`, `+${added}`].join(
    '\n',
  );
}

// The shape of #369: a new column label in the catalog and no doc in the diff.
const NEW_TEXT = diffFor(CATALOG, "  syncNoAccount: () => 'Sem conta',", "  syncLastUpdateColumn: () => 'Última atualização',");
const CATALOG_COMMENT = diffFor(CATALOG, '  // old note', '  // new note');
const CODE_ONLY = diffFor('src/commands/sync/list.ts', 'const a = 1;', 'const a = 2;');
// #392 reworked the catalog loader beside the catalogs and changed no text.
const LOADER = diffFor('src/lib/i18n/index.ts', '  for (let index = 0;', '  for (const [index, arg] of argv.entries()) {');
const README = diffFor('README.md', '# Lista as conexões', '# Lista as conexões e o status');
const GLOSSARY = diffFor('GLOSSARY.md', '**Connection**:', '**Connection** (bank link):');
// #396: a blank line added to the glossary used to satisfy the gate.
const BLANK_GLOSSARY = [
  'diff --git a/GLOSSARY.md b/GLOSSARY.md',
  '--- a/GLOSSARY.md',
  '+++ b/GLOSSARY.md',
  '@@ -1,0 +2 @@',
  '+  ',
].join('\n');

describe('decideDocs', () => {
  test('a feat that changes the catalogs without a doc is missing, as #369 was', () => {
    expect(decideDocs('feat(sync): show execution status', '', NEW_TEXT)).toEqual({ kind: 'missing' });
    expect(decideDocs('feat!: breaking text', '', NEW_TEXT)).toEqual({ kind: 'missing' });
  });

  test('the same diff passes once it touches README.md or GLOSSARY.md', () => {
    expect(decideDocs('feat(sync): show execution status', '', `${NEW_TEXT}\n${README}`)).toEqual({
      kind: 'documented',
      files: ['README.md'],
    });
    expect(decideDocs('feat(sync): show execution status', '', `${NEW_TEXT}\n${GLOSSARY}`)).toEqual({
      kind: 'documented',
      files: ['GLOSSARY.md'],
    });
  });

  test('a blank line in a doc is not a doc change (#396)', () => {
    expect(decideDocs('feat(sync): show execution status', '', `${NEW_TEXT}\n${BLANK_GLOSSARY}`)).toEqual({
      kind: 'missing',
    });
  });

  test('a blank line amid doc text is not a doc change, in a diff git writes with its context lines (#413)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mdcli-docs-context-'));
    try {
      await git(['init', '-q'], root);
      writeFileSync(join(root, 'GLOSSARY.md'), '# Glossary\n**Connection**: a bank link.\n**Rule**: a suggestion.\n');
      await commitAll(root, 'base');
      writeFileSync(join(root, 'GLOSSARY.md'), '# Glossary\n**Connection**: a bank link.\n\n**Rule**: a suggestion.\n');
      await commitAll(root, 'blank line');
      const blank = await diffAgainst('HEAD~1', { cwd: root });

      expect(blank).toContain('\n **Connection**: a bank link.\n');
      expect(decideDocs('feat(sync): show execution status', '', `${NEW_TEXT}\n${blank}`)).toEqual({ kind: 'missing' });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('every type that changes visible text is required, except a release (#396)', () => {
    expect(decideDocs('fix(sync): wording', '', NEW_TEXT)).toEqual({ kind: 'missing' });
    expect(decideDocs('refactor: move', '', NEW_TEXT)).toEqual({ kind: 'missing' });
    expect(decideDocs('chore(release): 1.2.0', '', NEW_TEXT)).toEqual({ kind: 'release' });
    expect(decideDocs('feat(sync): faster', '', CODE_ONLY)).toEqual({ kind: 'no-visible-text' });
    expect(decideDocs('chore(lint): typed loader', '', LOADER)).toEqual({ kind: 'no-visible-text' });
    expect(decideDocs('feat(sync): note', '', CATALOG_COMMENT)).toEqual({ kind: 'no-visible-text' });
  });

  test('a visible body reason exempts it; an empty or hidden one does not', () => {
    const title = 'feat(sync): show execution status';
    expect(decideDocs(title, 'Docs: isento — só muda uma mensagem de erro interna', NEW_TEXT)).toEqual({
      kind: 'exempt',
      reason: 'só muda uma mensagem de erro interna',
    });
    expect(decideDocs(title, 'Docs: isento', NEW_TEXT)).toEqual({ kind: 'invalid-exemption' });
    expect(decideDocs(title, '<!-- Docs: isento — escondido -->', NEW_TEXT)).toEqual({ kind: 'missing' });
    // A comment over several lines hides its inner line too (#399): the line alone reads as a valid exemption.
    expect(decideDocs(title, '<!--\nDocs: isento — escondido\n-->', NEW_TEXT)).toEqual({ kind: 'missing' });
    expect(decideDocs(title, 'Docs: isento — escondido', NEW_TEXT)).toEqual({ kind: 'exempt', reason: 'escondido' });
  });

  test('the untouched pull request template declares no exemption', () => {
    const template = readFileSync(join(import.meta.dir, '..', '.github', 'pull_request_template.md'), 'utf8');
    expect(parseDocsExemption(template)).toEqual({ kind: 'none' });
    expect(parseDocsExemption('Docs: isento: texto só de debug')).toEqual({ kind: 'valid', reason: 'texto só de debug' });
  });
});

describe('docs-gate CLI', () => {
  const script = join(import.meta.dir, '..', 'scripts', 'docs-gate.ts');

  async function runGate(title: string, body: string, diff: string): Promise<{ code: number; err: string }> {
    const dir = mkdtempSync(join(tmpdir(), 'mdcli-docs-gate-'));
    try {
      const bodyFile = join(dir, 'body.md');
      const diffFile = join(dir, 'change.diff');
      writeFileSync(bodyFile, body);
      writeFileSync(diffFile, diff);
      const result = await run(['bun', script, '--title', title, '--body-file', bodyFile, '--diff', diffFile]);
      return { code: result.exitCode, err: result.stderr };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  test('exits 1 on a feat without docs and 0 once README.md is in the diff', async () => {
    const missing = await runGate('feat(sync): show execution status', '', NEW_TEXT);
    expect(missing.code).toBe(1);
    expect(missing.err).toContain('Docs: isento — <motivo>');
    expect((await runGate('feat(sync): show execution status', '', `${NEW_TEXT}\n${README}`)).code).toBe(0);
  });
});

describe('replay-gates --gate docs', () => {
  const replay = join(import.meta.dir, '..', 'scripts', 'replay-gates.ts');

  async function commit(root: string, message: string, files: Record<string, string>): Promise<string> {
    for (const [path, content] of Object.entries(files)) {
      const target = join(root, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    return commitAll(root, message);
  }

  test('fires on the undocumented feat and passes the documented one', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mdcli-docs-replay-'));
    try {
      await git(['init', '-q'], root);
      await commit(root, 'base', { [CATALOG]: "export const a = { x: () => 'x' };\n", 'README.md': 'base\n' });
      const silent = await commit(root, 'feat(sync): new column', {
        [CATALOG]: "export const a = { x: () => 'x', y: () => 'y' };\n",
      });
      const documented = await commit(root, 'feat(sync): another column', {
        [CATALOG]: "export const a = { x: () => 'x', y: () => 'y', z: () => 'z' };\n",
        'README.md': 'base\nz\n',
      });

      const result = await run(['bun', replay, '--rev', 'HEAD', '--commits', '2', '--gate', 'docs'], { cwd: root });
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain(`${silent.slice(0, 7)} feat(sync): new column\n  docs: FIRED (required and missing:`);
      expect(result.stdout).toContain(
        `${documented.slice(0, 7)} feat(sync): another column\n  docs: FIRED (required: the diff updates README.md)`,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
