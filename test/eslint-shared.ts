import { afterAll, setDefaultTimeout } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ESLint } from 'eslint';
import { TEST_TIMEOUT_MS } from './timeouts.js';

// One typed ESLint for every test/eslint-*.test.ts (#401). `bun run test:rules`
// runs those files in one worker with --no-isolate, so this module, and the
// TypeScript program typed linting builds (about 1 GB and 5 s of CPU), is
// created once instead of once per file.
//
// The shared program keeps the text of the last lintText for each path. A test
// that lints a snippet over a real file (src/types/index.ts, say) would change
// the types every later file sees, and a "does not fire" test could then pass
// for free. Each file therefore calls sharedEslint(), whose afterAll lints every
// path the file changed back to its text on disk: the next file starts from the
// same state a fresh `new ESLint` of its own would give it.
//
// With CI=true typescript-eslint takes the process for a single `eslint .` run
// and types every text after the first from the file on disk, or not at all.
// These tests lint many texts over one path, so they say it is not (#474).
process.env.TSESTREE_SINGLE_RUN = 'false';
const ROOT = join(import.meta.dir, '..');
const real = new ESLint({ cwd: ROOT });
const dirty = new Set<string>();

function onDisk(path: string): string | undefined {
  return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
}

export type SharedEslint = Pick<ESLint, 'lintText' | 'calculateConfigForFile'>;

/** The paths a test changed that the next restoreFromDisk lints back, so a later file can see none is left. */
export function pendingRestores(): string[] {
  return [...dirty];
}

/** Lints every path a test changed back to its text on disk. */
export async function restoreFromDisk(): Promise<void> {
  for (const path of [...dirty]) {
    const text = onDisk(path);
    if (text !== undefined) await real.lintText(text, { filePath: path });
    dirty.delete(path);
  }
}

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
