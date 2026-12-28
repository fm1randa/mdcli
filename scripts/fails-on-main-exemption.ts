// Issue #237: the gate punishes a test that does not prove a fix (#186), not a
// refactor whose good test passes on both trees. The PR title and a reason
// declared in the body are the two visible ways to claim the exemption. Issue
// #481: the title alone does not count when the diff itself denies it, because it
// changes the text the CLI shows (#434) or removes a test (#438).

import { changesVisibleText, parseDiff, type DiffFile, type DiffLine } from './behavior-change.js';
import { visibleLines } from './visible-lines.js';

export const TEST_FILE = /^test\/.*\.test\.ts$/;

const EXEMPT_TITLE = /^(refactor|test|chore)(?:\([^)]*\))?!?\s*:/i;
const BODY_MARKER = /^fails-on-main:\s*isento\b(.*)$/i;
const BODY_REASON = /^\s*(?:[—–-]|:)\s*(\S.*?)\s*$/;

export type BodyExemption =
  | { kind: 'none' }
  | { kind: 'valid'; reason: string }
  | { kind: 'missing-reason' };

export type GateDecision =
  | { kind: 'not-required' }
  | { kind: 'exempt'; source: 'title' | 'body'; reason: string }
  | { kind: 'invalid-exemption'; reason: string }
  | {
      kind: 'required';
      /** Why the diff denies the exemption the title claims; empty when the title claims none. */
      titleRefusals: string[];
    };

/** The exempt conventional-commit type in a PR title, if any. */
export function exemptTitle(title: string): string | undefined {
  return EXEMPT_TITLE.exec(title.trim())?.[1]?.toLowerCase();
}

/**
 * A line `Fails-on-main: isento — <reason>` exempts the gate when the
 * rendered PR body shows it; a hidden one does not count.
 */
export function parseBodyExemption(body: string): BodyExemption {
  let declared = false;
  for (const { text } of visibleLines(body)) {
    const declaration = BODY_MARKER.exec(text.trim())?.[1];
    if (declaration === undefined) continue;
    declared = true;
    const reason = BODY_REASON.exec(declaration)?.[1];
    if (reason !== undefined) return { kind: 'valid', reason };
  }
  return declared ? { kind: 'missing-reason' } : { kind: 'none' };
}

// `test('title',`, or the second call of `test.each(...)('title',` and
// `test.skipIf(...)('title',`. A title that is not a literal is text only.
const TEST_DECLARATION = /(?:^[ \t]*(?:test|it)((?:\.\w+)*)|\))\(\s*(['"`])((?:\\.|(?!\2)[^\\])*)\2\s*,/gm;
const DISABLED_TEST = /\.(?:skip|todo)\b/;

function testTitles(files: readonly DiffFile[], kind: DiffLine['kind']): string[] {
  return files.flatMap((file) => {
    const lines = file.hunks.flat().filter((line) => line.kind === kind);
    return [...lines.map((line) => line.text).join('\n').matchAll(TEST_DECLARATION)]
      .flatMap(([, modifiers, , title]) => (title === undefined || DISABLED_TEST.test(modifiers ?? '') ? [] : [title]));
  });
}

/**
 * The titles of the tests the diff removes and does not add back anywhere, so a
 * test that moves or changes its body stays. A renamed or newly skipped test counts as removed.
 */
function removedTests(files: readonly DiffFile[]): string[] {
  const testFiles = files.filter((file) => TEST_FILE.test(file.path));
  const added = testTitles(testFiles, 'add');
  return testTitles(testFiles, 'remove').filter((title) => {
    const kept = added.indexOf(title);
    if (kept !== -1) added.splice(kept, 1);
    return kept === -1;
  });
}

/** What in the diff denies a behavior-preserving title. */
function titleRefusals(diff: string): string[] {
  const files = parseDiff(diff);
  const refusals = changesVisibleText(files) ? ['the diff changes the text catalog (src/lib/i18n/catalog/)'] : [];
  const removed = removedTests(files);
  if (removed.length > 0) refusals.push(`the diff removes tests: ${removed.map((title) => `"${title}"`).join(', ')}`);
  return refusals;
}

/** Decides whether the gate runs, and why it does not. `diff` covers src/, bin/ and test/. */
export function decideGate(productChanged: boolean, title: string, body: string, diff: string): GateDecision {
  if (!productChanged) return { kind: 'not-required' };

  const titleType = exemptTitle(title);
  const refusals = titleType ? titleRefusals(diff) : [];
  if (titleType && refusals.length === 0) {
    return {
      kind: 'exempt',
      source: 'title',
      reason: `the title declares \`${titleType}\`, a behavior-preserving change`,
    };
  }

  const bodyExemption = parseBodyExemption(body);
  if (bodyExemption.kind === 'valid') {
    return { kind: 'exempt', source: 'body', reason: bodyExemption.reason };
  }
  if (bodyExemption.kind === 'missing-reason') {
    return {
      kind: 'invalid-exemption',
      reason: 'the body declares `Fails-on-main: isento` without a reason; add one after `—` or `:`',
    };
  }
  return { kind: 'required', titleRefusals: refusals };
}

export function exemptionSummary(source: 'title' | 'body', reason: string): string {
  const skipped =
    source === 'title'
      ? `Skipped: ${reason}.`
      : `Skipped by the exemption declared in the PR body: ${reason}.`;
  return [
    '## fails-on-main: exempt',
    '',
    skipped,
    '',
    '`fix` and `feat` PRs that change behavior still need a test that fails on `main`.',
  ].join('\n');
}

export function invalidExemptionSummary(reason: string): string {
  return [
    '## fails-on-main: invalid exemption',
    '',
    `${reason}. The gate stays required until the body is fixed.`,
  ].join('\n');
}
