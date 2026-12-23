import { readFileSync } from 'node:fs';
import { changesBehavior, parseDiff } from './behavior-change.js';
import { DEFAULT_BASE, diffAgainst, parseRevisionFlag, parseValueFlag, repoRoot } from './git.js';
import { classifyCheckout } from './risk.js';

export interface ProvaStatus {
  present: boolean;
  web: boolean;
  before: boolean;
  after: boolean;
}

export interface ProvaCheck {
  required: boolean;
  ok: boolean;
  status: ProvaStatus;
  /** The API GETs the diff adds to src/ whose path no Web line of the proof names (#429). */
  unsourced: string[];
}

const PROVA_HEADING = /^##\s+Prova\s*$/i;
const SECTION_END = /^##\s+\S/;
const SUB_HEADING = /^#{2,3}\s+\S/;
const BEFORE_HEADING = /^###\s+Antes\s*\(main\)\s*$/i;
const AFTER_HEADING = /^###\s+Depois\s*\(branch\)\s*$/i;
const WEB_LINE = /^\s*Web:\s*\S/;
const NO_WEB_LINE = /^\s*sem equivalente na web\s*$/i;
const FENCE = /^\s*```/;

function sectionAfter(lines: string[], heading: RegExp): string[] | undefined {
  const start = lines.findIndex((line) => heading.test(line));
  if (start === -1) return undefined;
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index++) {
    if (SECTION_END.test(lines[index])) {
      end = index;
      break;
    }
  }
  return lines.slice(start + 1, end);
}

function subSection(lines: string[], heading: RegExp): string[] | undefined {
  const start = lines.findIndex((line) => heading.test(line));
  if (start === -1) return undefined;
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index++) {
    if (SUB_HEADING.test(lines[index])) {
      end = index;
      break;
    }
  }
  return lines.slice(start + 1, end);
}

function hasFilledFence(lines: string[]): boolean {
  let inFence = false;
  for (const line of lines) {
    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence && line.trim() !== '') return true;
  }
  return false;
}

function hasWebReference(lines: string[]): boolean {
  return lines.some((line) => WEB_LINE.test(line) || NO_WEB_LINE.test(line));
}

export function parseProva(body: string): ProvaStatus {
  const section = sectionAfter(body.split('\n'), PROVA_HEADING);
  if (!section) return { present: false, web: false, before: false, after: false };
  const before = subSection(section, BEFORE_HEADING);
  const after = subSection(section, AFTER_HEADING);
  return {
    present: true,
    web: hasWebReference(section),
    before: before !== undefined && hasFilledFence(before),
    after: after !== undefined && hasFilledFence(after),
  };
}

const SRC_PATH = /^src(?:\/|$)/;

// request<T>('GET', '/v1/x?y') or apiGet<T>(`/v2/x/${id}`): the endpoint a src/ line reads. A call
// split over lines is text only.
const API_GET = /\b(?:request(?:<[^(]*>)?\(\s*'GET'\s*,\s*|apiGet(?:<[^(]*>)?\(\s*)(?:'([^']*)'|`([^`]*)`)/g;

/** `/v1/usuarios/configuracoes?x=1` → `/usuarios/configuracoes`: the path the web's $http names, up to the first query or `${`. */
function endpointPath(literal: string): string {
  return literal.replace(/^\/v\d+(?=\/)/, '').split(/\?|\$\{/)[0].replace(/\/+$/, '');
}

function apiGets(lines: string[]): Set<string> {
  const paths = new Set<string>();
  for (const line of lines) {
    for (const match of line.matchAll(API_GET)) {
      const path = endpointPath(match[1] ?? match[2]);
      if (path !== '') paths.add(path);
    }
  }
  return paths;
}

/**
 * The API reads the diff adds to src/: a GET endpoint on an added line that no removed line reads
 * (a moved call is not new data). #420 read the usage settings from a GET the web never makes
 * (#429); its Web line cited the rule that used the data, not where the web reads it.
 */
function newApiReads(diff: string): string[] {
  const lines = parseDiff(diff)
    .filter((file) => SRC_PATH.test(file.path))
    .flatMap((file) => file.hunks.flat());
  const removed = apiGets(lines.filter((line) => line.kind === 'remove').map((line) => line.text));
  const added = apiGets(lines.filter((line) => line.kind === 'add').map((line) => line.text));
  return [...added].filter((path) => !removed.has(path)).sort();
}

/**
 * The new reads no Web line of the proof sources: each needs a `Web:` line that names its path, with
 * the bundle snippet where the web reads that data, unless the proof says there is no web equivalent.
 */
function unsourcedReads(body: string, diff: string): string[] {
  const section = sectionAfter(body.split('\n'), PROVA_HEADING) ?? [];
  if (section.some((line) => NO_WEB_LINE.test(line) || /^\s*Web:\s*sem equivalente na web\s*$/i.test(line))) return [];
  const webLines = section.filter((line) => WEB_LINE.test(line));
  // The whole path: /cadastros/contas/moedas does not source /cadastros/contas.
  const names = (line: string, path: string): boolean => line.split(path).slice(1).some((rest) => !/^[\w/]/.test(rest));
  return newApiReads(diff).filter((path) => !webLines.some((line) => names(line, path)));
}

/** The proof is required only when a src/ change carries behavior, not a comment. */
export function requiresProva(diff: string): boolean {
  return changesBehavior(parseDiff(diff), { includes: (path) => SRC_PATH.test(path) });
}

export function checkProva(body: string, diff: string): ProvaCheck {
  const required = requiresProva(diff);
  const status = parseProva(body);
  const unsourced = required ? unsourcedReads(body, diff) : [];
  return { required, ok: !required || (status.web && status.before && status.after && unsourced.length === 0), status, unsourced };
}

const HTML_COMMENT = /<!--[\s\S]*?-->/g;
const HEADING = /^(#{2,6})\s+(.*)$/;
const BLAST_RADIUS = /\b(?:raio de impacto|blast[ -]radius)\b/i;

/**
 * Whether the body has a heading that names the blast radius (`Raio de impacto` or `Blast radius`)
 * with visible text under it, before the next heading of the same or a higher level (#481). A
 * heading in a code block or an HTML comment is not a section.
 */
export function hasBlastRadius(body: string): boolean {
  let inFence = false;
  let sectionLevel: number | undefined;
  for (const line of body.replace(HTML_COMMENT, '').split('\n')) {
    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }
    const heading = inFence ? null : HEADING.exec(line);
    if (heading) {
      const level = heading[1].length;
      if (BLAST_RADIUS.test(heading[2])) sectionLevel = level;
      else if (sectionLevel !== undefined && level <= sectionLevel) sectionLevel = undefined;
    } else if (sectionLevel !== undefined && line.trim() !== '') {
      return true;
    }
  }
  return false;
}

interface Options {
  base: string;
  /** A caller-pinned `--base` fails when it does not resolve, as in scripts/risk.ts. */
  explicitBase: boolean;
  diff?: string;
  bodyFile?: string;
}

function parseOptions(argv: string[]): Options {
  const { value: base, rest } = parseRevisionFlag(argv, '--base');
  const diff = parseValueFlag(rest, '--diff', 'a file');
  const bodyFile = parseValueFlag(diff.rest, '--body-file', 'a file');
  if (bodyFile.rest.length > 0) throw new Error(`unknown argument: ${bodyFile.rest[0]}`);
  return { base: base ?? DEFAULT_BASE, explicitBase: base !== undefined, diff: diff.value, bodyFile: bodyFile.value };
}

async function main(): Promise<void> {
  try {
    const options = parseOptions(process.argv.slice(2));
    const body = options.bodyFile ? readFileSync(options.bodyFile, 'utf8') : (process.env.PR_BODY ?? '');
    const diff = options.diff ? readFileSync(options.diff, 'utf8') : await diffAgainst(options.base);
    // The classification type-checks src/ at the head and the base, so ask only when the answer matters.
    const risk = hasBlastRadius(body)
      ? undefined
      : await classifyCheckout(diff, await repoRoot(), options.base, options.explicitBase);
    if (risk?.risky) {
      console.error('prova: this PR is risky and needs a filled "## Raio de impacto" (or "## Blast radius") section in the body.');
      for (const reason of risk.reasons) console.error(`prova: risky because of ${reason.path} (${reason.topic}): ${reason.detail}`);
      process.exitCode = 1;
    }
    const check = checkProva(body, diff);

    if (!check.required) {
      console.log('prova: not required (no src/ behavior change)');
      return;
    }
    if (check.ok) {
      console.log('prova: filled with the web evidence, before (main) and after (branch)');
      return;
    }

    const missing: string[] = [];
    if (!check.status.present) missing.push('the "## Prova" section');
    if (!check.status.web) {
      missing.push('a "Web:" line with the bundle snippet (or "sem equivalente na web")');
    }
    if (!check.status.before) missing.push('a filled code block under "### Antes (main)"');
    if (!check.status.after) missing.push('a filled code block under "### Depois (branch)"');
    for (const path of check.unsourced) {
      missing.push(`a "Web:" line that names ${path} with the bundle snippet where the web reads that data (its source, not only the rule that uses it)`);
    }
    console.error(`prova: this PR changes src/ and needs ${missing.join(', ')}.`);
    console.error('prova: cite the web bundle ($HOME/.mdcli-team/ref/mdb.js) or say there is no web equivalent.');
    console.error('prova: run the commands against the mock (scripts/mock-api.ts), never a real account.');
    process.exitCode = 1;
  } catch (error) {
    console.error(`prova: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

if (import.meta.main) await main();
