import { afterEach, beforeEach, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from './run.js';

const ROOT = join(import.meta.dir, '..');
const FIELDS = JSON.stringify([
  { label: 'username', value: 'pessoa@example.com' },
  { label: 'password', value: 'senha-teste' },
  { label: 'otp', value: 'otpauth', totp: '123456' },
]);

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mdcli-op-'));
  // A fake `op` that logs one argument per line and prints the item.
  writeFileSync(join(dir, 'op'), `#!/bin/sh\nprintf '%s\\n' "$@" > "${dir}/args"\necho '${FIELDS}'\n`, { mode: 0o755 });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

// #486: the read goes through src/lib/child-process.ts, which gets the item
// name the user typed: it must stay one argument that no shell expands, and
// the credentials op prints must not reach the terminal.
test('op gets the item name as one literal argument, and its output is captured, not printed', async () => {
  const item = `Item Teste; touch ${dir}/injected $(touch ${dir}/injected) *`;
  const script =
    "import { writeFileSync } from 'node:fs';" +
    `import { getCredentialsFromOnePassword } from ${JSON.stringify(join(ROOT, 'src/lib/onepassword.ts'))};` +
    `writeFileSync(${JSON.stringify(join(dir, 'result'))}, JSON.stringify(await getCredentialsFromOnePassword(${JSON.stringify(item)})));`;

  const result = await run([process.execPath, '-e', script], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` } });

  expect(result).toEqual({ exitCode: 0, stdout: '', stderr: '' });
  expect(JSON.parse(readFileSync(join(dir, 'result'), 'utf8'))).toEqual({
    username: 'pessoa@example.com', password: 'senha-teste', otp: '123456',
  });
  expect(readFileSync(join(dir, 'args'), 'utf8').trimEnd().split('\n')).toEqual([
    'item', 'get', item, '--fields', 'label=username,label=password,label=otp', '--format', 'json',
  ]);
  expect(existsSync(join(dir, 'injected'))).toBe(false);
});
