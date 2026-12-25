import { describe, expect, test } from 'bun:test';
import { warmEslint } from './eslint-shared.js';

const eslint = await warmEslint();

async function localRules(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(`${code}\n`, { filePath });
  const fatal = result.messages.find((message) => message.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((message) => (message.ruleId?.startsWith('local/') ? [message.ruleId] : []));
}

const RULE = 'local/no-sync-spawn';
// Async spawn in src/ and bin/ is this other rule's (#486), and no concern of no-sync-spawn.
const ASYNC_RULE = 'local/no-raw-spawn';
const CALLER = 'src/commands/entries/import/edit.ts';
const OWNER = 'src/lib/child-process.ts';
const BIN = 'bin/cli.ts';

describe('local/no-sync-spawn', () => {
  test('fires on the named import the editor used', async () => {
    expect(
      await localRules("import { spawnSync } from 'node:child_process';\nexport const run = spawnSync;", CALLER),
    ).toEqual([RULE]);
  });

  test('fires on a namespace import and on the sync names it keeps', async () => {
    expect(
      await localRules("import * as cp from 'node:child_process';\nexport const run = cp.execSync;", CALLER),
    ).toEqual([RULE, RULE]);
  });

  test('fires on execFileSync from child_process and on spawnSync from bun', async () => {
    expect(
      await localRules("import { execFileSync } from 'child_process';\nexport const run = execFileSync;", CALLER),
    ).toEqual([RULE]);
    expect(await localRules("import { spawnSync } from 'bun';\nexport const run = spawnSync;", CALLER)).toEqual([RULE]);
  });

  test('fires on Bun.spawnSync and on a destructured execSync', async () => {
    expect(await localRules("export const result = Bun.spawnSync(['true']);", CALLER)).toEqual([RULE]);
    expect(await localRules("const { execSync } = Bun;\nexport { execSync };", CALLER)).toEqual([RULE]);
  });

  test('allows async spawn, and allows the sync names only in the owner', async () => {
    expect(await localRules("import { spawnSync } from 'node:child_process';\nexport const run = spawnSync;", CALLER)).toEqual([
      RULE,
    ]);
    expect(await localRules("import { spawn } from 'node:child_process';\nexport const run = spawn;", CALLER)).toEqual([ASYNC_RULE]);
    expect(await localRules("export const proc = Bun.spawn(['true']);", CALLER)).toEqual([ASYNC_RULE]);
    expect(
      await localRules("import { spawnSync } from 'node:child_process';\nexport const run = spawnSync;", OWNER),
    ).toEqual([]);
  });

  test('allows a type-only import, which calls nothing', async () => {
    expect(await localRules('import type { spawnSync } from "bun";\nexport type S = typeof spawnSync;', CALLER)).toEqual([]);
    expect(await localRules('import { type spawnSync } from "bun";\nexport type S = typeof spawnSync;', CALLER)).toEqual([]);
    expect(await localRules('import type { execSync } from "node:child_process";\nexport type S = typeof execSync;', CALLER)).toEqual([]);
    expect(await localRules('import { spawnSync } from "bun";\nspawnSync(["true"]);', CALLER)).toEqual([RULE]);
  });

  test('fires on a bun named import in bin/cli.ts', async () => {
    expect(await localRules("import { spawnSync } from 'bun';\nexport const run = spawnSync;", BIN)).toEqual([RULE]);
    expect(await localRules("import { spawn } from 'bun';\nexport const run = spawn;", BIN)).toEqual([ASYNC_RULE]);
  });

  test('fires on export * from bun and from node:child_process', async () => {
    expect(await localRules("export * from 'bun';", CALLER)).toEqual([ASYNC_RULE, RULE]);
    expect(await localRules("export * from 'node:child_process';", CALLER)).toEqual([RULE]);
    expect(await localRules("export { spawn } from 'bun';", CALLER)).toEqual([ASYNC_RULE]);
  });

  test('the owner may import the sync names only from node:child_process', async () => {
    expect(await localRules("import { execSync } from 'child_process';\nexport const run = execSync;", OWNER)).toEqual([]);
    expect(await localRules("import { spawnSync } from 'bun';\nexport const run = spawnSync;", OWNER)).toEqual([RULE]);
    expect(await localRules("export const result = Bun.spawnSync(['true']);", OWNER)).toEqual([RULE]);
    expect(await localRules("const { execSync } = Bun;\nexport { execSync };", OWNER)).toEqual([RULE]);
  });
});
