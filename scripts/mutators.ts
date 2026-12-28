import ts from 'typescript';
import type { DiffFile } from './behavior-change.js';
import { visibleLines } from './visible-lines.js';

// The mutations scripts/mutants.ts applies, and the text edits that carry them
// (#493). Each one is a form a manual sweep already found alive on main (#399,
// #413, #430), or the plain operator swap next to it. Pure functions of a
// file's text: this module runs nothing.

interface Edit {
  start: number;
  end: number;
  text: string;
}

export interface Mutant {
  path: string;
  /** The line that holds the mutated operator, from 1. */
  line: number;
  mutator: string;
  /** What changes, as `before → after`. */
  change: string;
  edit: Edit;
  /** The functions around it, innermost first, as numbered by instrument(); 0 is the module. */
  scopes: Scopes;
}

const BINARY: Partial<Record<ts.SyntaxKind, { mutator: string; to: string }>> = {
  [ts.SyntaxKind.LessThanToken]: { mutator: 'boundary', to: '<=' },
  [ts.SyntaxKind.LessThanEqualsToken]: { mutator: 'boundary', to: '<' },
  [ts.SyntaxKind.GreaterThanToken]: { mutator: 'boundary', to: '>=' },
  [ts.SyntaxKind.GreaterThanEqualsToken]: { mutator: 'boundary', to: '>' },
  [ts.SyntaxKind.EqualsEqualsToken]: { mutator: 'equality', to: '!=' },
  [ts.SyntaxKind.ExclamationEqualsToken]: { mutator: 'equality', to: '==' },
  [ts.SyntaxKind.EqualsEqualsEqualsToken]: { mutator: 'equality', to: '!==' },
  [ts.SyntaxKind.ExclamationEqualsEqualsToken]: { mutator: 'equality', to: '===' },
  [ts.SyntaxKind.AmpersandAmpersandToken]: { mutator: 'logical', to: '||' },
  [ts.SyntaxKind.BarBarToken]: { mutator: 'logical', to: '&&' },
  [ts.SyntaxKind.QuestionQuestionEqualsToken]: { mutator: 'nullish', to: '=' },
  [ts.SyntaxKind.MinusToken]: { mutator: 'arithmetic', to: '+' },
  [ts.SyntaxKind.AsteriskToken]: { mutator: 'arithmetic', to: '/' },
  [ts.SyntaxKind.SlashToken]: { mutator: 'arithmetic', to: '*' },
};
const QUANTIFIERS: Partial<Record<string, string>> = { some: 'every', every: 'some' };
const MUTATORS = new Set(['boundary', 'equality', 'logical', 'nullish', 'arithmetic', 'negation', 'condition', 'trim', 'quantifier']);

function parse(path: string, text: string): ts.SourceFile {
  return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith('.js') ? ts.ScriptKind.JS : ts.ScriptKind.TS);
}

function isNegation(node: ts.Node): node is ts.PrefixUnaryExpression {
  return ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken;
}

/** The mutation of one node, as an edit; `at` is the position whose line owns it. */
function mutationOf(node: ts.Node, source: ts.SourceFile): { mutator: string; at: number; edit: Edit } | undefined {
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken;
    const at = operator.getStart(source);
    if (operator.kind === ts.SyntaxKind.QuestionQuestionToken) {
      return { mutator: 'nullish', at, edit: { start: node.left.end, end: node.end, text: '' } };
    }
    const swap = BINARY[operator.kind];
    return swap && { mutator: swap.mutator, at, edit: { start: at, end: operator.end, text: swap.to } };
  }
  if (isNegation(node)) {
    // `!!x` is a conversion: only its outer `!` is a negation to drop.
    if (isNegation(node.parent)) return undefined;
    const at = node.getStart(source);
    return { mutator: 'negation', at, edit: { start: at, end: at + 1, text: '' } };
  }
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const { name, expression: target } = node.expression;
    const at = name.getStart(source);
    if (name.text === 'trim') return { mutator: 'trim', at, edit: { start: target.end, end: node.end, text: '' } };
    const quantifier = QUANTIFIERS[name.text];
    return quantifier === undefined ? undefined : { mutator: 'quantifier', at, edit: { start: at, end: name.end, text: quantifier } };
  }
  return undefined;
}

/** An `if` or ternary test that no other mutator touches (a call, a name, `x in y`) is negated as a whole. */
function conditionOf(node: ts.Node, source: ts.SourceFile): ReturnType<typeof mutationOf> {
  const test = ts.isIfStatement(node) ? node.expression : ts.isConditionalExpression(node) ? node.condition : undefined;
  if (test === undefined || mutationOf(test, source) !== undefined) return undefined;
  const start = test.getStart(source);
  return { mutator: 'condition', at: start, edit: { start, end: test.end, text: `!(${source.text.slice(start, test.end)})` } };
}

/** The functions around a node, innermost first; the module itself, 0, is always the last. */
type Scopes = readonly [number, ...number[]];

type Scope = ts.FunctionLikeDeclaration & { body: ts.ConciseBody };

function isScope(node: ts.Node): node is Scope {
  return ts.isFunctionLike(node) && 'body' in node && node.body !== undefined;
}

/** Visits every value node with the numbers of the functions around it, innermost first. */
function walk(source: ts.SourceFile, visit: (node: ts.Node, scopes: Scopes) => void): void {
  let count = 0;
  const step = (node: ts.Node, scopes: Scopes): void => {
    if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return;
    const inner: Scopes = isScope(node) ? [++count, ...scopes] : scopes;
    visit(node, inner);
    ts.forEachChild(node, (child) => step(child, inner));
  };
  step(source, [0]);
}

const oneLine = (text: string): string => text.replaceAll(/\s+/g, ' ').trim();

export function applyEdit(text: string, edit: Edit): string {
  return text.slice(0, edit.start) + edit.text + text.slice(edit.end);
}

/** Every mutant of the file, in source order. */
export function findMutants(path: string, text: string): Mutant[] {
  const source = parse(path, text);
  const mutants: Mutant[] = [];
  walk(source, (node, scopes) => {
    for (const found of [mutationOf(node, source), conditionOf(node, source)]) {
      if (found === undefined) continue;
      const { mutator, at, edit } = found;
      const shown = mutator === 'condition' ? { start: edit.start, end: edit.end } : { start: node.getStart(source), end: node.end };
      const before = text.slice(shown.start, shown.end);
      const after = applyEdit(before, { ...edit, start: edit.start - shown.start, end: edit.end - shown.start });
      mutants.push({
        path,
        line: source.getLineAndCharacterOfPosition(at).line + 1,
        mutator,
        change: `${oneLine(before)} → ${oneLine(after)}`,
        edit,
        scopes,
      });
    }
  });
  return mutants;
}

/**
 * The file with a call at the start of every function, and one at the end of
 * the module, that appends `<test file>\t<path>\t<scope>` to `log`. The test
 * file is the running one in a `bun test` process and, in a CLI it spawned,
 * the one PRELOAD left in the environment. The `typeof` keeps a function that
 * Playwright sends to the browser page working there.
 */
export function instrument(path: string, text: string, log: string): string {
  const source = parse(path, text);
  const hit = (scope: number): string => `typeof __mutantHit === 'function' && __mutantHit(${scope})`;
  const inserts: { at: number; text: string }[] = [];
  walk(source, (node, scopes) => {
    if (!isScope(node)) return;
    const scope = scopes[0];
    if (ts.isBlock(node.body)) {
      inserts.push({ at: node.body.getStart(source) + 1, text: `${hit(scope)};` });
    } else {
      inserts.push({ at: node.body.getStart(source), text: `(${hit(scope)}, (` }, { at: node.body.end, text: '))' });
    }
  });
  let out = text;
  for (const { at, text: insert } of inserts.sort((a, b) => b.at - a.at)) out = out.slice(0, at) + insert + out.slice(at);
  return `${out}
__mutantHit(0);
function __mutantHit(scope) {
  const env = process.env;
  const test = env.MDCLI_MUTANTS_PID === String(process.pid) ? Bun.main : (env.MDCLI_MUTANTS_TEST ?? '');
  const line = test + ${JSON.stringify(`\t${path}\t`)} + scope + '\\n';
  const seen = (globalThis.__mutantSeen ??= new Set());
  if (seen.has(line)) return;
  seen.add(line);
  process.getBuiltinModule('node:fs').appendFileSync(${JSON.stringify(log)}, line);
}
`;
}

/** Names the test file for the processes it spawns; a nested `bun test` keeps the outer name. */
export const PRELOAD = `const pid = String(process.pid);
if (process.env.MDCLI_MUTANTS_TEST === undefined || process.env.MDCLI_MUTANTS_PID === pid) {
  process.env.MDCLI_MUTANTS_TEST = Bun.main;
  process.env.MDCLI_MUTANTS_PID = pid;
}
`;

const DIRECTIVE = /^\s*\/\/\s*equivalent-mutant\b(.*)$/;
const DIRECTIVE_BODY = /^\s+(\w+)\s+--\s+(\S.*)$/;
const COMMENT_LINE = /^\s*\/\//;

interface Accepted {
  mutant: Mutant;
  reason: string;
}

/**
 * Splits off the mutants a `// equivalent-mutant <mutator> -- <why>` comment
 * accepts on the code line below it. A comment without a known mutator and a
 * reason, or one that no mutant of that line matches any more, is a problem.
 */
export function readAccepted(text: string, mutants: readonly Mutant[]): { open: Mutant[]; accepted: Accepted[]; problems: string[] } {
  const lines = text.split('\n');
  const reasons = new Map<Mutant, string>();
  const problems: string[] = [];
  for (const [index, line] of lines.entries()) {
    const directive = DIRECTIVE.exec(line)?.[1];
    if (directive === undefined) continue;
    const [, mutator, reason] = DIRECTIVE_BODY.exec(directive) ?? [];
    if (mutator === undefined || reason === undefined || !MUTATORS.has(mutator)) {
      problems.push(`line ${index + 1}: write // equivalent-mutant <${[...MUTATORS].join('|')}> -- <why no test can tell it apart>`);
      continue;
    }
    let target = index + 1;
    // The end of the file is no comment, so it ends the search too.
    while (COMMENT_LINE.test(lines[target] ?? '')) target++;
    const matched = mutants.filter((mutant) => mutant.line === target + 1 && mutant.mutator === mutator);
    if (matched.length === 0) problems.push(`line ${index + 1}: line ${target + 1} has no ${mutator} mutant to accept; remove the comment`);
    for (const mutant of matched) reasons.set(mutant, reason.trim());
  }
  return {
    open: mutants.filter((mutant) => !reasons.has(mutant)),
    accepted: [...reasons].map(([mutant, reason]) => ({ mutant, reason })),
    problems,
  };
}

const MUTATED = /^(?:src\/.+(?<!\.d)\.ts|eslint-rules\/.+\.js)$/;

export interface ChangedMutants {
  open: Mutant[];
  /** Each mutant a comment accepts, as `<path>:<line> [<mutator>] <change> (<reason>)`. */
  accepted: string[];
  problems: string[];
}

export const show = (mutant: Mutant): string => `${mutant.path}:${mutant.line} [${mutant.mutator}] ${mutant.change}`;

/**
 * The mutants on the src/ and eslint-rules/ lines the diff adds. `read` answers
 * the file at the head, or undefined when the head does not have it.
 */
export async function mutantsOfDiff(
  files: readonly DiffFile[],
  read: (path: string) => string | undefined | Promise<string | undefined>
): Promise<ChangedMutants> {
  const changed: ChangedMutants = { open: [], accepted: [], problems: [] };
  for (const { path, hunks } of files) {
    const text = MUTATED.test(path) ? await read(path) : undefined;
    if (text === undefined) continue;
    const added = new Set(hunks.flat().flatMap(({ kind, line }) => (kind === 'add' ? [line] : [])));
    const { open, accepted, problems } = readAccepted(text, findMutants(path, text));
    changed.problems.push(...problems.map((problem) => `${path} ${problem}`));
    changed.open.push(...open.filter((mutant) => added.has(mutant.line)));
    changed.accepted.push(...accepted.filter(({ mutant }) => added.has(mutant.line)).map(({ mutant, reason }) => `${show(mutant)} (${reason})`));
  }
  return changed;
}

/** The entry without its line number: a merge into the branch moves it after the author copied the list. */
const listed = (text: string): string => oneLine(text.replaceAll(/:\d+(?= \[\w+\] )/g, ''));

/** The accepted mutants the PR body does not show, one body line for each (JAR-050). */
export function unlistedMutants(body: string, accepted: readonly string[]): string[] {
  const lines = visibleLines(body).map(({ text }) => listed(text));
  return accepted.filter((entry) => {
    // Pasted outside inline code, an entry with `*` or `<T>` in it reads as Markdown.
    const forms = [entry, visibleLines(entry).map(({ text }) => text).join(' ')].map(listed);
    const at = lines.findIndex((line) => forms.some((form) => line.includes(form)));
    if (at !== -1) lines.splice(at, 1);
    return at === -1;
  });
}
