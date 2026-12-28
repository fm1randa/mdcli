import { describe, expect, test } from 'bun:test';
import { parseDocsExemption } from '../scripts/docs-gate.js';
import { parseBodyExemption } from '../scripts/fails-on-main-exemption.js';
import { unlistedMutants } from '../scripts/mutators.js';
import { hasBlastRadius, parseProva } from '../scripts/prova.js';
import { visibleLines } from '../scripts/visible-lines.js';

const MUTANT = 'src/a.ts:2 [boundary] a > b → a >= b (same max)';

/** What each merge gate reads in a PR body, as whether it accepts the body. */
const GATES = {
  'blast radius': { line: 'Muda só o gate.', accepts: (line: string) => hasBlastRadius(`## Raio de impacto\n\n${line}`) },
  'web line': { line: 'Web: sem equivalente na web', accepts: (line: string) => parseProva(`## Prova\n\n${line}`).web },
  'accepted mutant': { line: MUTANT, accepts: (line: string) => unlistedMutants(line, [MUTANT]).length === 0 },
  'docs exemption': { line: 'Docs: isento — motivo', accepts: (line: string) => parseDocsExemption(line).kind === 'valid' },
  'fails-on-main exemption': {
    line: 'Fails-on-main: isento — motivo',
    accepts: (line: string) => parseBodyExemption(line).kind === 'valid',
  },
};

function accepting(wrap: (line: string) => string): string[] {
  return Object.entries(GATES).flatMap(([name, { line, accepts }]) => (accepts(wrap(line)) ? [name] : []));
}

describe('every gate reads only what the rendered PR body shows (JAR-054)', () => {
  test.each<[string, (line: string) => string]>([
    ['plain text', (line) => line],
    ['a CRLF body', (line) => `texto\r\n${line}\r\n`],
    ['text after a closed comment', (line) => `<!-- nota -->\n\n${line}`],
    ['text after `<!--` in inline code', (line) => `O \`<!--\` sem fechar\n\n${line}`],
    ['an open <details>', (line) => `<details>\n<summary>x</summary>\n\n${line}\n\n</details>`],
    ['text after a generic type', (line) => `Troca Contract<T> por outro.\n\n${line}`],
    ['text after a footnote and a heading', (line) => `[^1]: nota\n\n### Raio de impacto\n\n${line}`],
  ])('accepts %s', (_name, wrap) => {
    expect(accepting(wrap)).toEqual(Object.keys(GATES));
  });

  test.each<[string, (line: string) => string]>([
    ['a closed comment', (line) => `<!-- ${line} -->`],
    ['a comment left open', (line) => `<!--\n${line}`],
    ['a comment left open before a blank line', (line) => `texto\n<!-- nota\n\n${line}`],
    ['a link definition', (line) => `[//]: # "${line}"`],
    ['a link definition with its title on the next line', (line) => `[x]: #\n"${line}"`],
    ['a footnote nothing refers to', (line) => `[^1]: nota\n${line}`],
    ['the indented part of a footnote', (line) => `[^1]: nota\n\n    ${line}`],
    ['an HTML attribute', (line) => `<p title="\n\n${line}\n\n">`],
    ['an image description', (line) => `![${line}](x.png)`],
    ['a processing instruction', (line) => `<?x\n\n${line}`],
    ['a <style>', (line) => `<style>\n\n${line}\n\n</style>`],
    ['a <template>', (line) => `<template>\n\n${line}\n\n</template>`],
    ['a hidden element', (line) => `<div hidden>\n\n${line}\n\n</div>`],
  ])('refuses text in %s', (_name, wrap) => {
    expect(accepting(wrap)).toEqual([]);
  });

  test('a proof inside a comment left open is absent', () => {
    const body = '## Prova\n\nWeb: x\n\n### Antes (main)\n```\na\n```\n### Depois (branch)\n```\nb\n```';
    expect(parseProva(body)).toEqual({ present: true, web: true, before: true, after: true });
    expect(parseProva(`<!--\n${body}`).present).toBe(false);
  });

  test('an accepted mutant may be pasted raw or as code, with Markdown in it', () => {
    const entry = 'src/a.ts:2 [logical] a * b * c || f<T>(`x`) → a && f<T>(`x`) (`T` is *never* here)';
    expect(unlistedMutants(`- ${entry}`, [entry])).toEqual([]);
    expect(unlistedMutants(`- \`\`${entry}\`\``, [entry])).toEqual([]);
    expect(unlistedMutants(`\`\`\`\n${entry}\n\`\`\``, [entry])).toEqual([]);
    expect(unlistedMutants(`- ${entry.replace('never', 'always')}`, [entry])).toEqual([entry]);
  });
});

describe('visibleLines', () => {
  test('gives each shown line with its heading level and whether it is code', () => {
    const body = [
      '## Título &amp; `code` <!-- oculto -->',
      'um\ndois &lt;b&gt;',
      '- item\n\n  outro\n- [x] feito',
      '```sh\n## não é título\n\n<!-- fica -->\n```',
      '| a | b |\n|---|---|\n| 1 | 2 |',
      '<p>&nbsp;</p>',
    ].join('\n\n');
    expect(visibleLines(body).map(({ text, heading, code }) => [text.trim(), heading ?? (code ? 'code' : 'text')])).toEqual([
      ['Título & `code`', 2],
      ['um', 'text'],
      ['dois <b>', 'text'],
      ['- item', 'text'],
      ['outro', 'text'],
      ['- feito', 'text'],
      ['## não é título', 'code'],
      ['<!-- fica -->', 'code'],
      ['a', 'text'],
      ['b', 'text'],
      ['1', 'text'],
      ['2', 'text'],
      ['', 'text'],
    ]);
  });

  test('an empty list item leaves no bullet on the next line', () => {
    expect(visibleLines('-\n\ntexto').map(({ text }) => text)).toEqual(['texto']);
  });
});
