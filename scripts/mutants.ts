import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseInteger } from '../src/utils/parse.js';
import { parseDiff } from './behavior-change.js';
import { diffAgainst, git, parseBase, parseValueFlag, repoRoot, WORKING_TREE } from './git.js';
import { runMutants } from './mutant-runner.js';
import { findMutants, readAccepted, type Mutant } from './mutators.js';

// Mutation testing over the diff (#493). Surviving mutants only showed up in
// manual sweeps after the merge (#399, #413, #430). This mutates the lines the
// branch adds or changes in src/ and eslint-rules/ and fails when every test
// that reaches one still passes. An equivalent mutant is accepted next to the
// code: `// equivalent-mutant <mutator> -- <why>` on the line above it.
//
// Usage: bun scripts/mutants.ts [--base <rev>] [--budget <seconds>]

const MUTATED = /^(?:src\/.+(?<!\.d)\.ts|eslint-rules\/.+\.js)$/;
const TEST_FILE = /^test\/.+\.test\.ts$/;
/** Past this the run stops and names what it did not evaluate, without failing for it. */
const DEFAULT_BUDGET_SECONDS = 480;

const show = (mutant: Mutant): string => `${mutant.path}:${mutant.line} [${mutant.mutator}] ${mutant.change}`;

function parseOptions(argv: string[]): { base: string; budget: number } {
  const { base, rest } = parseBase(argv);
  const what = 'a whole number of seconds of at least 1';
  const { value, rest: unknown } = parseValueFlag(rest, '--budget', what);
  if (unknown.length > 0) throw new Error(`unknown argument: ${unknown[0]}`);
  const budget = value === undefined ? DEFAULT_BUDGET_SECONDS : parseInteger(value, 1);
  if (budget === undefined) throw new Error(`--budget needs ${what}`);
  return { base, budget };
}

interface Selection {
  mutants: Mutant[];
  changedTests: Set<string>;
  problems: string[];
}

/** The mutants on the lines the diff adds, minus the accepted ones. */
async function select(root: string, base: string): Promise<Selection> {
  const files = parseDiff(await diffAgainst(base, { head: WORKING_TREE, flags: ['--unified=0', '--diff-filter=AM'], cwd: root }));
  const selection: Selection = { mutants: [], changedTests: new Set(), problems: [] };
  for (const { path, hunks } of files) {
    if (TEST_FILE.test(path)) selection.changedTests.add(path);
    if (!MUTATED.test(path)) continue;
    const added = new Set(hunks.flat().flatMap(({ kind, line }) => (kind === 'add' ? [line] : [])));
    const text = readFileSync(join(root, path), 'utf8');
    const { open, accepted, problems } = readAccepted(text, findMutants(path, text));
    selection.problems.push(...problems.map((problem) => `${path} ${problem}`));
    selection.mutants.push(...open.filter((mutant) => added.has(mutant.line)));
    for (const { mutant, reason } of accepted) {
      if (added.has(mutant.line)) console.log(`mutants: accepted as equivalent: ${show(mutant)} (${reason})`);
    }
  }
  return selection;
}

function interruptSignal(): AbortSignal {
  const controller = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM'] as const) process.once(name, () => controller.abort());
  return controller.signal;
}

async function main(): Promise<void> {
  try {
    const { base, budget } = parseOptions(process.argv.slice(2));
    const root = await repoRoot();
    const { mutants, changedTests, problems } = await select(root, base);
    for (const problem of problems) console.error(`mutants: ${problem}`);
    if (problems.length > 0) process.exitCode = 1;
    if (mutants.length === 0) {
      console.log(`mutants: nothing to mutate in the src/ and eslint-rules/ lines changed since ${base}`);
      return;
    }
    const listed = await git(['ls-files', '--cached', '--others', '--exclude-standard', '--deduplicate', '--', 'test'], root);
    const deleted = new Set((await git(['ls-files', '--deleted', '--', 'test'], root)).split('\n'));
    const tests = listed.split('\n').filter((path) => TEST_FILE.test(path) && !deleted.has(path));
    console.log(`mutants: ${mutants.length} mutant(s) in the lines changed since ${base}, ${budget} s at most`);
    const interrupted = interruptSignal();
    const signal = AbortSignal.any([interrupted, AbortSignal.timeout(budget * 1000)]);
    const { outcomes, red } = await runMutants({ root, mutants, tests, changedTests, signal });
    if (interrupted.aborted) throw new Error('interrupted');

    if (red.length > 0) console.log(`mutants: ⚠ red without any mutant, so not used: ${red.join(', ')}`);
    const counts = { killed: 0, survived: 0, 'not-evaluated': 0 };
    for (const [mutant, outcome] of outcomes) {
      counts[outcome.kind]++;
      if (outcome.kind === 'not-evaluated') console.log(`mutants: ⚠ not evaluated within ${budget} s: ${show(mutant)}`);
      if (outcome.kind !== 'survived') continue;
      const why = outcome.tests === 0 ? 'no test reaches it' : `${outcome.tests} test file(s) reach it and pass`;
      console.error(`mutants: SURVIVED ${show(mutant)} (${why})`);
    }
    console.log(`mutants: ${counts.killed} killed, ${counts.survived} survived, ${counts['not-evaluated']} not evaluated`);
    if (counts.survived === 0) return;
    console.error('mutants: add a test that fails with the mutant applied, or, when no input can tell it apart,');
    console.error('mutants: put `// equivalent-mutant <mutator> -- <why>` on the line above it.');
    process.exitCode = 1;
  } catch (error) {
    console.error(`mutants: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

if (import.meta.main) await main();
