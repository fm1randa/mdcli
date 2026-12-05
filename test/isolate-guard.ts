import { relative, resolve } from 'node:path';

// A serial `bun test` (bun 1.4.2) without `--isolate` runs test/setup.ts once,
// for the first file, and shares its modules with every later file. Its
// setDefaultTimeout then holds only for that first file: the next ones get
// bun's 5 s default, which cut the second browser file's hook in CI (#379,
// #391). `bun run test:browser` passes `--isolate`, and `--parallel` implies
// it; `bun test test/browser-` typed directly does not, and bunfig.toml has no
// `isolate` key on bun 1.4.2. So a file whose hooks need the suite deadline
// asks here whether the preload ran for it (#399). `bun run test:rules` is the
// one group that runs without isolation on purpose, to share one typed ESLint
// (#401); test/eslint-shared.ts sets the suite deadline again for each file.

/** The file the preload last ran for. Shared by every later file of a run without isolation. */
let preloadedFor: string | undefined;

/** Called by test/setup.ts: the file this preload run belongs to. */
export function markPreload(file: string): void {
  preloadedFor = resolve(file);
}

function isolationRefusal(file: string, preloaded: string | undefined): string {
  const ranFor = preloaded === undefined ? 'no file' : relative(process.cwd(), preloaded);
  return (
    `${relative(process.cwd(), file)} runs without its own test/setup.ts preload (it ran for ${ranFor}), so it has bun's 5 s ` +
    'default instead of TEST_TIMEOUT_MS. Run it with `bun run test:browser` or pass --isolate to bun test.'
  );
}

/** Throws unless test/setup.ts ran for `file` (by default the file bun is running now). */
export function requireOwnPreload(file: string = Bun.main): void {
  if (preloadedFor !== resolve(file)) throw new Error(isolationRefusal(file, preloadedFor));
}
