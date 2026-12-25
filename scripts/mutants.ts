import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseInteger } from '../src/utils/parse.js';
import { parseDiff } from './behavior-change.js';
import { diffAgainst, git, parseBase, parseValueFlag, repoRoot, WORKING_TREE } from './git.js';
import { runMutants } from './mutant-runner.js';
import { mutantsOfDiff, show, type ChangedMutants } from './mutators.js';

// Mutation testing over the diff (#493). Surviving mutants only showed up in
// manual sweeps after the merge (#399, #413, #430). This mutates the lines the
// branch adds or changes in src/ and eslint-rules/ and fails when every test
// that reaches one still passes. An equivalent mutant is accepted next to the
// code, `// equivalent-mutant <mutator> -- <why>` on the line above it, and
// listed in the PR body, which scripts/prova.ts checks (JAR-050).
//
// Usage: bun scripts/mutants.ts [--base <rev>] [--budget <seconds>]

const TEST_FILE = /^test\/.+\.test\.ts$/;
/** Past this the run stops and names what it did not evaluate, without failing for it. */
const DEFAULT_BUDGET_SECONDS = 480;

function parseOptions(argv: string[]): { base: string; budget: number } {
  const { base, rest } = parseBase(argv);
  const what = 'a whole number of seconds of at least 1';
  const { value, rest: unknown } = parseValueFlag(rest, '--budget', what);
  if (unknown.length > 0) throw new Error(`unknown argument: ${unknown[0]}`);
  const budget = value === undefined ? DEFAULT_BUDGET_SECONDS : parseInteger(value, 1);
  if (budget === undefined) throw new Error(`--budget needs ${what}`);
  return { base, budget };
}

/** The mutants on the lines the diff adds, and the test files it touches. */
async function select(root: string, base: string): Promise<ChangedMutants & { changedTests: Set<string> }> {
  const files = parseDiff(await diffAgainst(base, { head: WORKING_TREE, flags: ['--unified=0', '--diff-filter=AM'], cwd: root }));
  const changed = await mutantsOfDiff(files, (path) => readFileSync(join(root, path), 'utf8'));
  return { ...changed, changedTests: new Set(files.map(({ path }) => path).filter((path) => TEST_FILE.test(path))) };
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
    const { open: mutants, accepted, changedTests, problems } = await select(root, base);
    for (const entry of accepted) console.log(`mutants: accepted as equivalent: ${entry}`);
    if (accepted.length > 0) console.log('mutants: copy each accepted line above into the PR body; the prova check requires it.');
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
