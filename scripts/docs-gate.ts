import { readFileSync } from 'node:fs';
import { changesBehavior, parseDiff, type DiffFile } from './behavior-change.js';
import { diffAgainst, parseBase, parseValueFlag } from './git.js';

// Issue #387: #369 changed what `sync list` and `entries import list` print and
// shipped without a line in the README or the glossary. A PR that changes the
// text the CLI shows (the i18n catalogs, which hold the help text too) must
// change a line of the user docs, or say in the body why it does not. Issue
// #396: any type counts, not only `feat`, and a blank line is not a doc change.
// A release PR only bumps the version, so it is the one title left out. Only
// the catalogs hold the text: a refactor of the loader beside them (#392's
// index.ts) is not a change the user reads.

const RELEASE_TITLE = /^chore\(release\)!?\s*:/i;
const VISIBLE_TEXT = /^src\/lib\/i18n\/catalog\//;
const DOC_FILES: readonly string[] = ['README.md', 'README.en.md', 'GLOSSARY.md'];
const BODY_MARKER = /^docs:\s*isento\b(.*)$/i;
const BODY_REASON = /^\s*(?:[—–-]|:)\s*(\S.*?)\s*$/;
const HTML_COMMENT = /<!--[\s\S]*?-->/g;

export type DocsExemption = { kind: 'none' } | { kind: 'valid'; reason: string } | { kind: 'missing-reason' };

export type DocsDecision =
  | { kind: 'release' }
  | { kind: 'no-visible-text' }
  | { kind: 'documented'; files: string[] }
  | { kind: 'exempt'; reason: string }
  | { kind: 'invalid-exemption' }
  | { kind: 'missing' };

/**
 * A line `Docs: isento — <reason>` exempts the gate. An HTML comment does not
 * count: the reason must be visible in the rendered PR body.
 */
export function parseDocsExemption(body: string): DocsExemption {
  let declared = false;
  for (const line of body.replace(HTML_COMMENT, '').split('\n')) {
    const marker = BODY_MARKER.exec(line.trim());
    if (!marker) continue;
    declared = true;
    const reason = BODY_REASON.exec(marker[1]);
    if (reason) return { kind: 'valid', reason: reason[1] };
  }
  return declared ? { kind: 'missing-reason' } : { kind: 'none' };
}

/** A doc counts only when the diff adds or removes a line with text in it. */
function changesText(file: DiffFile): boolean {
  return file.hunks.some((hunk) => hunk.some((line) => line.kind !== 'context' && line.text.trim() !== ''));
}

function touchedDocs(files: readonly DiffFile[]): string[] {
  return DOC_FILES.filter((doc) => files.some((file) => file.path === doc && changesText(file)));
}

/** Whether a PR with this title, body and diff must touch the user docs, and whether it did. */
export function decideDocs(title: string, body: string, diff: string): DocsDecision {
  if (RELEASE_TITLE.test(title.trim())) return { kind: 'release' };
  const files = parseDiff(diff);
  // A comment in a catalog is not text the user sees.
  if (!changesBehavior(files, { includes: (path) => VISIBLE_TEXT.test(path) })) return { kind: 'no-visible-text' };
  const docs = touchedDocs(files);
  if (docs.length > 0) return { kind: 'documented', files: docs };
  const exemption = parseDocsExemption(body);
  if (exemption.kind === 'valid') return { kind: 'exempt', reason: exemption.reason };
  if (exemption.kind === 'missing-reason') return { kind: 'invalid-exemption' };
  return { kind: 'missing' };
}

/** One line per decision, shared by the CI step and `scripts/replay-gates.ts`. */
export function describeDocs(decision: DocsDecision): string {
  switch (decision.kind) {
    case 'release':
      return 'not required: the title is a chore(release)';
    case 'no-visible-text':
      return 'not required: the diff does not change src/lib/i18n/catalog/';
    case 'documented':
      return `required: the diff updates ${decision.files.join(', ')}`;
    case 'exempt':
      return `required and exempt by the PR body: ${decision.reason}`;
    case 'invalid-exemption':
      return 'required: the body declares `Docs: isento` without a reason; add one after `—` or `:`';
    case 'missing':
      return 'required and missing: a PR that changes src/lib/i18n/catalog/ changes no non-blank line of README.md, README.en.md, GLOSSARY.md';
  }
}

function docsGatePasses(decision: DocsDecision): boolean {
  return decision.kind !== 'missing' && decision.kind !== 'invalid-exemption';
}

interface Options {
  base: string;
  diff?: string;
  title?: string;
  bodyFile?: string;
}

function parseOptions(argv: string[]): Options {
  const { base, rest } = parseBase(argv);
  const diff = parseValueFlag(rest, '--diff', 'a file');
  const title = parseValueFlag(diff.rest, '--title', 'a PR title');
  const bodyFile = parseValueFlag(title.rest, '--body-file', 'a file');
  if (bodyFile.rest.length > 0) throw new Error(`unknown argument: ${bodyFile.rest[0]}`);
  return { base, diff: diff.value, title: title.value, bodyFile: bodyFile.value };
}

async function main(): Promise<void> {
  try {
    const options = parseOptions(process.argv.slice(2));
    const title = options.title ?? process.env.PR_TITLE ?? '';
    const body = options.bodyFile ? readFileSync(options.bodyFile, 'utf8') : (process.env.PR_BODY ?? '');
    const diff = options.diff ? readFileSync(options.diff, 'utf8') : await diffAgainst(options.base);
    const decision = decideDocs(title, body, diff);
    if (docsGatePasses(decision)) {
      console.log(`docs-gate: ${describeDocs(decision)}`);
      return;
    }
    console.error(`docs-gate: ${describeDocs(decision)}.`);
    console.error('docs-gate: update README.md and README.en.md (or GLOSSARY.md) with what the user now sees,');
    console.error('docs-gate: or add a visible line `Docs: isento — <motivo>` to the PR body.');
    process.exitCode = 1;
  } catch (error) {
    console.error(`docs-gate: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

if (import.meta.main) await main();
