import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseDiff } from '../scripts/behavior-change.js';
import { git } from '../scripts/git.js';
import { commitAll } from './git-repo.js';

const ROOT = join(import.meta.dir, '..');
const API_CLIENT = ['src/lib/api.ts', 'src/lib/api'] as const;

/**
 * Runs `callback` in a temporary repository that holds the real API client and
 * every real src/ file `diff` touches, with origin/main at its only commit. The risk
 * classifier type-checks every src/ file of the checkout it runs in: about 5 s
 * of CPU per child over the whole tree, which broke the test deadline on a
 * loaded machine (#498), and well under 1 s over these files.
 */
export async function withApiCheckout<T>(diff: string, callback: (root: string) => Promise<T>): Promise<T> {
  const touched = parseDiff(diff).map((file) => file.path).filter((path) => path.startsWith('src/') && existsSync(join(ROOT, path)));
  const root = mkdtempSync(join(tmpdir(), 'mdcli-api-checkout-'));
  try {
    for (const path of [...API_CLIENT, ...touched]) cpSync(join(ROOT, path), join(root, path), { recursive: true });
    await git(['init', '-q'], root);
    await git(['update-ref', 'refs/remotes/origin/main', await commitAll(root, 'base')], root);
    return await callback(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
