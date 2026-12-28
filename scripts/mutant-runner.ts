import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { git, spawn } from './git.js';
import { applyEdit, instrument, PRELOAD, type Mutant } from './mutators.js';

// Runs mutants against the tests that reach them (#493), in throwaway
// worktrees, so the checkout is never edited.

type Outcome =
  | { kind: 'killed' }
  | { kind: 'survived'; tests: number }
  /** The time budget ended before every test that reaches it ran. */
  | { kind: 'not-evaluated' };

export interface RunReport {
  outcomes: Map<Mutant, Outcome>;
  /** Test files that fail without any mutant, so they cannot judge one. */
  red: string[];
}

interface Suite {
  matches: (test: string) => boolean;
  /** The flags package.json runs the suite with; a mutant's run uses fewer workers. */
  flags: (workers: number) => string[];
}

const RULE_TEST = /^test\/eslint-.*\.test\.ts$/;
const BROWSER_TEST = /^test\/browser-.*\.test\.ts$/;
const RULES: Suite = { matches: (test) => RULE_TEST.test(test), flags: () => ['--parallel=1', '--no-isolate'] };
const BROWSER: Suite = { matches: (test) => BROWSER_TEST.test(test), flags: () => ['--isolate'] };
const UNIT: Suite = {
  matches: (test) => !RULE_TEST.test(test) && !BROWSER_TEST.test(test),
  flags: (workers) => [`--parallel=${workers}`],
};
const BASELINE_WORKERS = 4;
const MUTANT_WORKERS = 2;
/** Files per `bun test` of a mutant: small enough that only a mutant that hangs reaches HANG_MS. */
const BATCH = 10;
const HANG_MS = 180_000;

/** The suites that execute a file: the lint rules run only in theirs, and only browser code needs Chrome. */
function suitesFor(path: string): Suite[] {
  if (path.startsWith('eslint-rules/')) return [RULES];
  return path.startsWith('src/lib/browser') ? [UNIT, BROWSER] : [UNIT];
}

/** Replays every lint rule's `before` fixture without naming the rule. */
const RULES_PROOF = 'test/eslint-rules-proof.test.ts';

/**
 * The order the tests run in: the ones of the file itself, then the ones the
 * diff changes, then the rest of its suites.
 */
const ROUNDS = ['own', 'changed', 'rest'] as const;
type Round = (typeof ROUNDS)[number];

/** A src/ file's own tests import it or have its name; a lint rule's name the rule. */
function isOwn(path: string, test: string, text: string): boolean {
  const module = path.replace(/\.[jt]s$/, '');
  const name = basename(module) === 'index' ? basename(dirname(module)) : basename(module);
  if (path.startsWith('eslint-rules/')) return text.includes(name);
  return text.includes(`/${module}.js'`) || basename(test, '.test.ts') === name;
}

class Trees {
  private readonly dir = mkdtempSync(join(tmpdir(), 'mdcli-mutants-'));
  private readonly paths: string[] = [];
  readonly log = join(this.dir, 'hits.tsv');

  constructor(private readonly root: string) {}

  /** A worktree at HEAD with the checkout's uncommitted edits over it. */
  async add(): Promise<string> {
    const tree = join(this.dir, `tree-${this.paths.length}`);
    this.paths.push(tree);
    await git(['worktree', 'add', '--detach', tree, 'HEAD'], this.root);
    const edited = await git(['diff', '--no-renames', '--name-only', '-z', 'HEAD'], this.root);
    const untracked = await git(['ls-files', '--others', '--exclude-standard', '-z'], this.root);
    for (const path of `${edited}${untracked}`.split('\0').filter((entry) => entry !== '')) {
      rmSync(join(tree, path), { force: true });
      if (!existsSync(join(this.root, path))) continue;
      mkdirSync(dirname(join(tree, path)), { recursive: true });
      cpSync(join(this.root, path), join(tree, path));
    }
    const modules = join(this.root, 'node_modules');
    // .gitignore has `node_modules/`, so a symlinked one is untracked and already copied above.
    if (existsSync(modules) && !existsSync(join(tree, 'node_modules'))) symlinkSync(modules, join(tree, 'node_modules'), 'dir');
    return tree;
  }

  async remove(): Promise<void> {
    try {
      for (const tree of this.paths) {
        if (existsSync(tree)) await git(['worktree', 'remove', '--force', tree], this.root);
      }
    } finally {
      rmSync(this.dir, { recursive: true, force: true });
    }
  }
}

/** `<path>\t<scope>` → the test files that ran it. */
type Hits = Map<string, Set<string>>;

function readHits(log: string, tree: string): Hits {
  const hits: Hits = new Map();
  if (!existsSync(log)) return hits;
  for (const line of readFileSync(log, 'utf8').split('\n')) {
    const [test, path, scope] = line.split('\t');
    if (test === undefined || scope === undefined) continue;
    const file = test === '' ? '' : relative(tree, test);
    // Module code runs once per process, so every function of the file counts for it too.
    for (const key of [`${path}\t${scope}`, `${path}\t0`]) {
      const tests = hits.get(key) ?? new Set();
      hits.set(key, tests.add(file));
    }
  }
  return hits;
}

/** The tests that ran the innermost function around the mutant that any test ran. */
function reaching(mutant: Mutant, hits: Hits): ReadonlySet<string> {
  for (const scope of mutant.scopes) {
    const tests = hits.get(`${mutant.path}\t${scope}`);
    if (tests !== undefined) return tests;
  }
  return new Set();
}

/** The files bun's JUnit report counts as run without a failure. */
function greenFiles(xml: string): Set<string> {
  const green = new Set<string>();
  for (const { 0: tag } of xml.matchAll(/<testsuite [^>]*>/g)) {
    const file = / file="([^"]+)"/.exec(tag)?.[1];
    if (file === undefined) continue;
    if (tag.includes(' failures="0"')) green.add(file);
    else green.delete(file);
  }
  return green;
}

export interface RunInput {
  root: string;
  mutants: readonly Mutant[];
  /** Every test file, and the ones the diff changes. */
  tests: readonly string[];
  changedTests: ReadonlySet<string>;
  /** Ends the run: the time budget or an interrupt. */
  signal: AbortSignal;
}

class Run {
  /** Alive so far, with tests still to run. */
  private readonly open: Set<Mutant>;
  private readonly tried = new Map<Mutant, number>();
  private readonly outcomes = new Map<Mutant, Outcome>();
  private readonly red = new Set<string>();
  private readonly texts: ReadonlyMap<string, string>;

  constructor(
    private readonly input: RunInput,
    private readonly trees: Trees
  ) {
    this.open = new Set(input.mutants);
    this.texts = new Map(input.tests.map((test) => [test, this.text(test)]));
  }

  private settle(mutant: Mutant, kind: 'killed' | 'survived'): void {
    this.open.delete(mutant);
    this.outcomes.set(mutant, kind === 'killed' ? { kind } : { kind, tests: this.tried.get(mutant) ?? 0 });
  }

  /** The tests of a round for one file, in its suites. */
  private testsFor(path: string, round: Round): string[] {
    const suites = suitesFor(path);
    const inSuites = [...this.texts].filter(([test]) => suites.some((suite) => suite.matches(test)));
    const own = new Set(inSuites.filter(([test, text]) => isOwn(path, test, text)).map(([test]) => test));
    const isRule = path.startsWith('eslint-rules/');
    // Typed linting makes each rule test file cost seconds, and a rule that
    // some test names is not tested by the files about other rules.
    if (round === 'rest' && isRule && own.size > 0) return [];
    return inSuites.flatMap(([test]) => {
      if (round === 'own') return own.has(test) || (isRule && test === RULES_PROOF) ? [test] : [];
      return round === 'rest' || this.input.changedTests.has(test) ? [test] : [];
    });
  }

  private text(path: string): string {
    return readFileSync(join(this.input.root, path), 'utf8');
  }

  /** Runs the tests once without a mutant: which are green, and which code each one reaches. */
  private async baseline(tree: string, tests: readonly string[]): Promise<Set<string>> {
    const green = new Set<string>();
    for (const suite of [UNIT, RULES, BROWSER]) {
      const files = tests.filter(suite.matches);
      if (files.length === 0) continue;
      const report = join(tree, 'mutants-junit.xml');
      rmSync(report, { force: true });
      const flags = [...suite.flags(BASELINE_WORKERS), '--preload', './mutants-preload.ts', '--reporter=junit', `--reporter-outfile=${report}`];
      await spawn(['bun', 'test', ...flags, ...files.map((file) => `./${file}`)], { cwd: tree, signal: this.input.signal });
      if (this.input.signal.aborted) break;
      const passed = existsSync(report) ? greenFiles(readFileSync(report, 'utf8')) : new Set<string>();
      for (const file of files) (passed.has(file) ? green : this.red).add(file);
    }
    return green;
  }

  /** True when a test fails with the mutant applied; a run that hangs is a failure too. */
  private async kills(tree: string, mutant: Mutant, tests: readonly string[]): Promise<boolean> {
    const target = join(tree, mutant.path);
    const text = this.text(mutant.path);
    writeFileSync(target, applyEdit(text, mutant.edit));
    try {
      for (const suite of [UNIT, RULES, BROWSER]) {
        const files = tests.filter(suite.matches);
        for (let start = 0; start < files.length; start += BATCH) {
          const batch = files.slice(start, start + BATCH).map((file) => `./${file}`);
          const signal = AbortSignal.any([this.input.signal, AbortSignal.timeout(HANG_MS)]);
          const result = await spawn(['bun', 'test', '--bail', ...suite.flags(MUTANT_WORKERS), ...batch], { cwd: tree, signal });
          if (this.input.signal.aborted) return false;
          if (result.exitCode !== 0) return true;
        }
      }
      return false;
    } finally {
      writeFileSync(target, text);
    }
  }

  /** Runs `queue` on every worker tree at once, one mutant per tree. */
  private async drain(workers: readonly string[], queue: { mutant: Mutant; tests: string[] }[], last: boolean): Promise<void> {
    const pending = queue.values();
    const work = async (tree: string): Promise<void> => {
      for (const { mutant, tests } of pending) {
        if (this.input.signal.aborted) return;
        const dead = await this.kills(tree, mutant, tests);
        if (this.input.signal.aborted) return;
        this.tried.set(mutant, (this.tried.get(mutant) ?? 0) + tests.length);
        if (dead) this.settle(mutant, 'killed');
        else if (last) this.settle(mutant, 'survived');
      }
    };
    await Promise.all(workers.map(work));
  }

  /**
   * One round at a time, each only for what is still alive: most mutants die
   * in the first two, which spares the full run the last one starts with.
   */
  async execute(): Promise<void> {
    const { mutants, signal } = this.input;
    const probe = await this.trees.add();
    writeFileSync(join(probe, 'mutants-preload.ts'), PRELOAD);
    for (const path of new Set(mutants.map((mutant) => mutant.path))) {
      writeFileSync(join(probe, path), instrument(path, this.text(path), this.trees.log));
    }
    const workers: string[] = [];
    const wanted = Math.min(mutants.length, Math.max(1, Math.floor(availableParallelism() / MUTANT_WORKERS)));
    while (workers.length < wanted) workers.push(await this.trees.add());

    const ran = new Set<string>();
    for (const round of ROUNDS) {
      const byPath = new Map([...this.open].map(({ path }) => [path, this.testsFor(path, round).filter((test) => !ran.has(test))]));
      const last = round === 'rest';
      for (const mutant of last ? [...this.open] : []) {
        if (byPath.get(mutant.path)?.length === 0) this.settle(mutant, 'survived');
      }
      const candidates = [...new Set([...this.open].flatMap(({ path }) => byPath.get(path) ?? []))];
      const green = await this.baseline(probe, candidates);
      if (signal.aborted) return;
      for (const test of candidates) ran.add(test);
      const hits = readHits(this.trees.log, probe);
      const queue = [...this.open].map((mutant) => {
        const reached = reaching(mutant, hits);
        // A child that got a clean environment could belong to any test.
        return { mutant, tests: candidates.filter((test) => green.has(test) && (reached.has(test) || reached.has(''))) };
      });
      await this.drain(workers, queue, last);
      if (signal.aborted) return;
    }
  }

  report(): RunReport {
    const outcomes = new Map(this.input.mutants.map((mutant) => [mutant, this.outcomes.get(mutant) ?? { kind: 'not-evaluated' as const }]));
    return { outcomes, red: [...this.red] };
  }
}

export async function runMutants(input: RunInput): Promise<RunReport> {
  const trees = new Trees(input.root);
  try {
    const run = new Run(input, trees);
    await run.execute();
    return run.report();
  } finally {
    await trees.remove();
  }
}
