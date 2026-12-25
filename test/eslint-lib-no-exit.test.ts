import { describe, expect, test } from 'bun:test';
import { git } from '../scripts/git.js';
import { warmEslint } from './eslint-shared.js';

const ROOT = `${import.meta.dir}/..`;
const eslint = await warmEslint();

async function hits(code: string, filePath: string): Promise<number[]> {
  const [result] = await eslint.lintText(code, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId === 'no-restricted-imports' ? [m.line] : []));
}

// main when JAR-016 was filed: two library modules called exitWithError, so their
// refusals could only be observed through a subprocess.
const BEFORE = '5de2c05';
const COPIES: Record<string, number[]> = {
  'src/lib/reference.ts': [4],
  'src/lib/aliases.ts': [4],
};

describe('src/lib importing the exit helpers of src/utils/action.ts', () => {
  for (const [path, lines] of Object.entries(COPIES)) {
    test(`fails lint on the copy ${path} carried at ${BEFORE}`, async () => {
      expect(await hits(await git(['show', `${BEFORE}:${path}`], ROOT), path)).toEqual(lines);
    });
  }

  test('fails each form of import and re-export, at any depth and spelling of the path', async () => {
    const forms = [
      "import { exitWithError } from '../utils/action.js';",
      "import { exitWithError as fail } from '../utils/action.js';",
      "import * as exits from '../utils/action.js';",
      "import { exitAfterFlush } from '../utils/action';",
      "import { action } from '../utils/action.ts';",
      "export { exitWithError } from '../utils/action.js';",
      "export * from '../utils/action.js';",
      "import type { action as Action } from '../utils/action.js';",
      "import '../utils/action.js';",
    ].join('\n');
    expect(await hits(forms, 'src/lib/reference.ts')).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const nested = "import { exitWithError } from '../../utils/action.js';";
    expect(await hits(nested, 'src/lib/api/budget.ts')).toEqual([1]);
  });

  test('passes in src/commands, and on the other utils a library module reads', async () => {
    const command = "import { action, exitWithError } from '../utils/action.js';";
    expect(await hits(command, 'src/commands/alias.ts')).toEqual([]);
    const library = await git(['show', 'HEAD:src/lib/aliases.ts'], ROOT);
    expect(library).toContain("from '../utils/logger.js'");
    expect(await hits(library, 'src/lib/aliases.ts')).toEqual([]);
    const reference = await git(['show', 'HEAD:src/lib/reference.ts'], ROOT);
    expect(await hits(reference, 'src/lib/reference.ts')).toEqual([]);
  });
});
