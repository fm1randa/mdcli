import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { git } from '../scripts/git.js';
import { checkProva, hasBlastRadius, parseProva, requiresProva } from '../scripts/prova.js';
import { withApiCheckout } from './api-checkout.js';
import { run } from './run.js';

const BEFORE = ['### Antes (main)', '', '```sh', '$ mdcli entries import run -a 201 --dry-run', 'Dry run: 1 entry', '```'].join(
  '\n',
);
const AFTER = ['### Depois (branch)', '', '```sh', '$ mdcli entries import run -a 201 --dry-run', 'Dry run: 1 entry, 0 changes', '```'].join(
  '\n',
);
const WEB = 'Web: mdb.js 13776-13792 (the sync PUT the web fires on load)';

function diffFor(path: string, removed: string, added: string): string {
  return [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, '@@ -1 +1 @@', `-${removed}`, `+${added}`].join(
    '\n',
  );
}

const BEHAVIOR = diffFor('src/program.ts', 'const value = 1;', 'const value = 2;');
const COMMENT_ONLY = diffFor('src/program.ts', '// old note', '// new note');
const DOCS_ONLY = diffFor('README.md', 'old text', 'new text');

describe('parseProva', () => {
  test('the untouched pull request template is not a filled proof', () => {
    const template = readFileSync(join(import.meta.dir, '..', '.github', 'pull_request_template.md'), 'utf8');
    expect(parseProva(template)).toEqual({ present: true, web: false, before: false, after: false });
  });

  test('a body without the section is absent', () => {
    expect(parseProva('## Problema\n\ntexto\n\n## Verificação\n\nnada')).toEqual({
      present: false,
      web: false,
      before: false,
      after: false,
    });
  });

  test('an empty section has neither side filled', () => {
    const body = ['## Prova', '', '<!-- rode contra o mock -->', '', '### Antes (main)', '', '### Depois (branch)', ''].join('\n');
    expect(parseProva(body)).toEqual({ present: true, web: false, before: false, after: false });
  });

  test('only the before block is not enough', () => {
    const body = ['## Prova', '', BEFORE, '', '### Depois (branch)', '', '<!-- coloque a saída aqui -->', ''].join('\n');
    expect(parseProva(body)).toEqual({ present: true, web: false, before: true, after: false });
  });

  test('before and after blocks plus a Web line are a filled proof', () => {
    const body = ['## Problema', '', 'texto', '', '## Prova', '', WEB, '', BEFORE, '', AFTER, '', '## Verificação', '', 'ok'].join('\n');
    expect(parseProva(body)).toEqual({ present: true, web: true, before: true, after: true });
  });
});

describe('web evidence', () => {
  function proof(web: string): string {
    return ['## Prova', '', web, '', BEFORE, '', AFTER].join('\n');
  }

  test('accepts a bundle snippet on a Web line', () => {
    expect(parseProva(proof(WEB)).web).toBe(true);
  });

  test('accepts saying there is no web equivalent', () => {
    expect(parseProva(proof('Web: sem equivalente na web')).web).toBe(true);
    expect(parseProva(proof('sem equivalente na web')).web).toBe(true);
  });

  test('an empty Web line and a Web line outside the proof do not count', () => {
    expect(parseProva(proof('Web:')).web).toBe(false);
    const outside = ['## Problema', '', WEB, '', '## Prova', '', BEFORE, '', AFTER].join('\n');
    expect(parseProva(outside).web).toBe(false);
  });
});

describe('checkProva', () => {
  test('requires the proof only when src/ changes behavior', () => {
    expect(requiresProva(DOCS_ONLY)).toBe(false);
    expect(requiresProva(BEHAVIOR)).toBe(true);
    expect(requiresProva(diffFor('src/commands/entries/list.ts', 'const a = 1;', 'const a = 2;'))).toBe(true);
  });

  test('does not require a proof for a comment-only src change', () => {
    expect(requiresProva(COMMENT_ONLY)).toBe(false);
    expect(requiresProva(diffFor('src/program.ts', '/** old */', '/** new */'))).toBe(false);
  });

  test('fails a src change without a filled proof and passes with one', () => {
    expect(checkProva('## Problema\n\nnada', BEHAVIOR).ok).toBe(false);
    const body = ['## Prova', '', WEB, '', BEFORE, '', AFTER].join('\n');
    expect(checkProva(body, BEHAVIOR).ok).toBe(true);
  });

  test('fails before and after blocks that cite no web evidence', () => {
    const body = ['## Prova', '', BEFORE, '', AFTER].join('\n');
    expect(checkProva(body, BEHAVIOR)).toEqual({
      required: true,
      ok: false,
      status: { present: true, web: false, before: true, after: true },
      unsourced: [],
    });
  });

  test('does not require a proof for a docs-only change', () => {
    expect(checkProva('## Problema\n\nnada', DOCS_ONLY)).toEqual({
      required: false,
      ok: true,
      status: { present: false, web: false, before: false, after: false },
      unsourced: [],
    });
  });
});

describe('the source of a new API read (#429)', () => {
  const ROOT = join(import.meta.dir, '..');
  // #420 (7ff871d) read the usage settings from GET /v1/usuarios/configuracoes, which the web never
  // makes; its proof cited only the rule that used them (mdb.js 22106-22116), never where the web reads them.
  const PR_420 = '7ff871d';
  const PR_420_PROVA = readFileSync(join(import.meta.dir, 'fixtures', 'prova', 'pr-420-prova.md'), 'utf8');

  function proof(web: string): string {
    return ['## Prova', '', web, '', BEFORE, '', AFTER].join('\n');
  }

  /** The new reads a filled proof that cites only a rule leaves unsourced. */
  function newApiReads(diff: string): unknown {
    return checkProva(proof(WEB), diff).unsourced;
  }

  test('fails the #420 merge, whose Web line cites the rule and not the source of the data', async () => {
    const diff = await git(['show', '--format=', PR_420, '--', 'src'], ROOT);
    expect(newApiReads(diff)).toEqual(['/usuarios/configuracoes']);
    expect(checkProva(PR_420_PROVA, diff)).toMatchObject({ required: true, ok: false, unsourced: ['/usuarios/configuracoes'] });
    const sourced = PR_420_PROVA.replace('## Prova\n', '## Prova\n\nWeb: GET /usuarios/configuracoes, mdb.js 1-2\n');
    expect(checkProva(sourced, diff)).toMatchObject({ ok: true, unsourced: [] });
  });

  test('reads the endpoint path of request and apiGet with a literal or a template, without version or query', () => {
    const diff = [
      'diff --git a/src/lib/api/x.ts b/src/lib/api/x.ts',
      '--- a/src/lib/api/x.ts',
      '+++ b/src/lib/api/x.ts',
      '@@ -1,1 +1,4 @@',
      "-  return request<A>('GET', '/v1/antigo');",
      "+  return request<A<B>>('GET', '/v1/novo/lista?paginate=false');",
      '+  return apiGet<B>(`/v2/outro/${id}/itens`);',
      "+  return request('GET', '/v1/antigo');",
      "+  return request('POST', '/v1/escrita', body);",
    ].join('\n');
    expect(newApiReads(diff)).toEqual(['/novo/lista', '/outro']);
  });

  test('does not count a GET outside src/ or one the diff only moves', () => {
    const moved = [
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -1 +1 @@',
      "-  request<A>('GET', '/v1/cadastros/contas?meta=true');",
      "+  const r = request<A>('GET', '/v1/cadastros/contas?meta=true&x=1');",
    ].join('\n');
    expect(newApiReads(moved)).toEqual([]);
    expect(checkProva(proof(WEB), moved).ok).toBe(true);
    expect(newApiReads(diffFor('scripts/mock-x.ts', '', "request('GET', '/v1/novo')"))).toEqual([]);
  });

  test('a new read needs a Web line naming its path, or the proof saying there is no web equivalent', () => {
    const diff = diffFor('src/lib/api/x.ts', 'const a = 1;', "  return request<A>('GET', '/v1/usuarios/novo');");
    expect(checkProva(proof(WEB), diff)).toMatchObject({ ok: false, unsourced: ['/usuarios/novo'] });
    expect(checkProva(proof('Web: mdb.js 10-12 lê `$http.get("/usuarios/novo")`'), diff)).toMatchObject({ ok: true, unsourced: [] });
    expect(checkProva(proof('Web: sem equivalente na web'), diff)).toMatchObject({ ok: true, unsourced: [] });
    expect(checkProva(proof('Web: mdb.js 10 lê `/usuarios/novos`'), diff).unsourced).toEqual(['/usuarios/novo']);
    const outside = ['## Problema', '', 'Web: /usuarios/novo', '', proof(WEB)].join('\n');
    expect(checkProva(outside, diff).unsourced).toEqual(['/usuarios/novo']);
  });
});

describe('hasBlastRadius (#481)', () => {
  test('accepts a heading that names it with text under it, sub-headings included', () => {
    expect(hasBlastRadius('## Raio de impacto\n\nSó o gate.')).toBe(true);
    expect(hasBlastRadius('### Blast radius (PR `risco`)\n- só o gate')).toBe(true);
    expect(hasBlastRadius('## Risco (`/blast-radius`)\n### Escrita\nnenhuma')).toBe(true);
    expect(hasBlastRadius('## Raio de impacto\n```\n$ rg gate\n```')).toBe(true);
  });

  test('refuses an absent, empty, hidden or quoted section', () => {
    for (const body of [
      '',
      'Raio de impacto: nenhum',
      '## Raio de impacto\n\n## Prova\ntexto',
      '### Raio de impacto\n## Prova\ntexto',
      '## Raio de impacto\n### Escrita\n\n## Prova\ntexto',
      '## Raio de impacto\n<!-- preencha\naqui -->\n',
      '<!--\n## Raio de impacto\ntexto\n-->',
      '```\n## Raio de impacto\ntexto\n```',
    ]) {
      expect(hasBlastRadius(body)).toBe(false);
    }
  });

  test('the untouched pull request template is not a filled section', () => {
    const template = readFileSync(join(import.meta.dir, '..', '.github', 'pull_request_template.md'), 'utf8');
    expect(template).toContain('## Raio de impacto');
    expect(hasBlastRadius(template)).toBe(false);
  });
});

describe('prova CLI', () => {
  const script = join(import.meta.dir, '..', 'scripts', 'prova.ts');

  // A filled section skips the risk classification, which type-checks the checkout's src/ twice.
  const BLAST = '## Raio de impacto\n\nSó o que o diff toca.\n\n';

  async function runProva(body: string, diff: string): Promise<{ code: number; out: string; err: string }> {
    const dir = mkdtempSync(join(tmpdir(), 'mdcli-prova-'));
    try {
      const bodyFile = join(dir, 'body.md');
      const diffFile = join(dir, 'change.diff');
      writeFileSync(bodyFile, body);
      writeFileSync(diffFile, diff);
      return await withApiCheckout(['src/commands/entries/update.ts'], async (cwd) => {
        const result = await run(['bun', script, '--body-file', bodyFile, '--diff', diffFile], { cwd });
        return { code: result.exitCode, out: result.stdout, err: result.stderr };
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  test('passes a src change with the Web line and both blocks and fails without them', async () => {
    const filled = [BLAST, '## Prova', '', WEB, '', BEFORE, '', AFTER].join('\n');
    expect((await runProva(filled, BEHAVIOR)).code).toBe(0);

    const noWeb = [BLAST, '## Prova', '', BEFORE, '', AFTER].join('\n');
    const missingWeb = await runProva(noWeb, BEHAVIOR);
    expect(missingWeb.code).toBe(1);
    expect(missingWeb.err).toContain('Web:');

    const failed = await runProva(BLAST + BEFORE, BEHAVIOR);
    expect(failed.code).toBe(1);
    expect(failed.err).toContain('### Depois (branch)');
  });

  // #397 changed the gate workflow and no src/ file; #438 changed writes in src/ with a filled proof.
  // Neither body said what the change could reach.
  test.each([
    ['#397', '5fc5c3b', '.github/workflows/prova.yml (security)'],
    ['#438', '66baf4e', 'src/commands/entries/update.ts (write)'],
  ])('fails the risky %s merge without a blast radius section and passes it with one', async (_pr, sha, reason) => {
    const diff = await git(['show', '--format=', '--no-renames', sha], join(import.meta.dir, '..'));
    const body = ['## Problema', '', 'texto', '', '## Prova', '', 'Web: sem equivalente na web', '', BEFORE, '', AFTER].join('\n');
    const [failed, passed] = await Promise.all([
      runProva(body, diff),
      runProva(BLAST + body, diff),
    ]);
    expect(failed.code).toBe(1);
    expect(failed.err).toContain('"## Raio de impacto"');
    expect(failed.err).toContain(reason);
    expect(passed).toMatchObject({ code: 0, err: '' });
  });

  test('names the new read whose source the proof does not cite', async () => {
    const diff = diffFor('src/lib/api/x.ts', 'const a = 1;', "  return request<A>('GET', '/v1/usuarios/novo');");
    const result = await runProva([BLAST, '## Prova', '', WEB, '', BEFORE, '', AFTER].join('\n'), diff);
    expect(result.code).toBe(1);
    expect(result.err).toContain('a "Web:" line that names /usuarios/novo');
  });

  test('passes a docs-only change and a comment-only src change without the section', async () => {
    const docs = await runProva('## Problema\n\nnada', DOCS_ONLY);
    expect(docs.code).toBe(0);
    expect(docs.out).toContain('not required');

    const comment = await runProva('## Problema\n\nnada', COMMENT_ONLY);
    expect(comment.code).toBe(0);
    expect(comment.out).toContain('not required');
  });
});
