import { afterAll, setDefaultTimeout } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ESLint, type Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { TEST_TIMEOUT_MS } from './timeouts.js';

// One typed ESLint for every test/eslint-*.test.ts (#401). `bun run test:rules`
// runs those files in one worker with --no-isolate, so this module, and the
// TypeScript program typed linting builds (about 1 GB and 5 s of CPU), is
// created once instead of once per file.
//
// The shared program keeps the text of the last lintText for each path. A test
// that lints a snippet over a real file (src/types/index.ts, say) would change
// the types every later file sees, and a "does not fire" test could then pass
// for free. Each file therefore calls warmEslint(), whose afterAll parses every
// path the file changed back to its text on disk: the next file starts from the
// same state a fresh `new ESLint` of its own would give it.
//
// With CI=true typescript-eslint takes the process for a single `eslint .` run
// and types every text after the first from the file on disk, or not at all.
// These tests lint many texts over one path, so they say it is not (#474).
process.env.TSESTREE_SINGLE_RUN = 'false';
const ROOT = join(import.meta.dir, '..');
const real = new ESLint({ cwd: ROOT });
const parser: Linter.Parser = tseslint.parser;
const dirty = new Set<string>();

function onDisk(path: string): string | undefined {
  return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
}

export type SharedEslint = Pick<ESLint, 'lintText' | 'calculateConfigForFile'>;

/** The paths a test changed that the next restoreFromDisk puts back, so a later file can see none is left. */
export function pendingRestores(): string[] {
  return [...dirty];
}

/**
 * Gives the programs back the text on disk of every path a test changed. The
 * parser alone updates them: a full lint of each path ran every typed rule in
 * the hook and broke its deadline on a loaded machine (#498).
 */
export async function restoreFromDisk(): Promise<void> {
  for (const path of [...dirty]) {
    const text = onDisk(path);
    const config = await real.calculateConfigForFile(path);
    if (text !== undefined && config !== undefined) {
      if (!('parseForESLint' in parser)) throw new Error('typescript-eslint has no parseForESLint; restoreFromDisk cannot reset its programs');
      parser.parseForESLint(text, Object.assign({ filePath: path }, config.languageOptions?.parserOptions));
    }
    dirty.delete(path);
  }
}

// Typed linting builds one TypeScript program for src/ and bin/ (tsconfig.src.json)
// and another for test/ and scripts/ (tsconfig.json), each on the first lintText
// of a file in it, for about 20 s of CPU. bun orders the files as it likes, so
// that bill landed in whichever test came first and broke its deadline on a
// loaded machine (#498).
const PROGRAM_SAMPLES = ['src/types/index.ts', 'test/timeouts.ts'] as const;
let warm: Promise<void> | undefined;

async function buildPrograms(): Promise<void> {
  // The text on disk, so the warm-up leaves nothing to restore.
  for (const path of PROGRAM_SAMPLES) await real.lintText(readFileSync(join(ROOT, path), 'utf8'), { filePath: path });
}

/**
 * The shared ESLint with both programs built. Every rule test file awaits it
 * at its top level, where bun applies no test or hook deadline.
 */
export async function warmEslint(): Promise<SharedEslint> {
  await (warm ??= buildPrograms());
  return sharedEslint();
}

/** The shared ESLint without the programs; only test/probes/ uses it, to keep a child run cheap. */
export function sharedEslint(): SharedEslint {
  // Without isolation test/setup.ts runs once, and bun 1.4.2 keeps its
  // setDefaultTimeout only for the first file: the next ones would get bun's
  // 5 s default. Each file sets the suite deadline again here.
  setDefaultTimeout(TEST_TIMEOUT_MS);
  afterAll(restoreFromDisk);
  return {
    calculateConfigForFile: (filePath) => real.calculateConfigForFile(filePath),
    lintText(code, options) {
      if (options?.filePath !== undefined) {
        const path = resolve(ROOT, options.filePath);
        if (code === onDisk(path)) dirty.delete(path);
        else dirty.add(path);
      }
      return real.lintText(code, options);
    },
  };
}
