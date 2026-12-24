import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHome, MANUAL_AUTH, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';

let api: MockApi;
let home: TestHome;
let bin: string;

beforeEach(() => {
  api = startMockApi();
  home = createHome({ ...MANUAL_AUTH, opItem: 'Item Teste', captchaApiKey: 'chave-teste' });
  // A PATH with only bun, so an `op` installed on the machine is never run.
  bin = join(home.dir, 'bin');
  mkdirSync(bin);
  symlinkSync(process.execPath, join(bin, 'bun'));
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

/** Puts a fake `op` on the PATH that logs its arguments and exits with `code`. */
function fakeOp(code: number): () => string {
  const log = join(home.dir, 'op-args');
  writeFileSync(join(bin, 'op'), `#!/bin/sh\necho "$@" >> "${log}"\necho 9.9.9\necho op-noise >&2\nexit ${code}\n`, { mode: 0o755 });
  return () => readFileSync(log, 'utf8');
}

describe('auth doctor', () => {
  test('with op, a captcha key and a login, reports each one and none of the op output', async () => {
    const opArgs = fakeOp(0);

    const result = await runCli(['auth', 'doctor'], { home, api, extraEnv: { PATH: bin } });

    expect(result.exitCode).toBe(0);
    expect(opArgs()).toBe('--version\n');
    expect(result.output).toContain(`Platform: ${process.platform}`);
    expect(result.output).toContain('Chrome profile not found');
    expect(result.output).toContain('Edge profile not found');
    expect(result.output).toContain('Firefox profile not found');
    expect(result.output).toContain('1Password CLI ("op") found on PATH');
    expect(result.output).toContain('2captcha API key configured');
    expect(result.output).toContain('Currently authenticated via');
    expect(result.output).not.toContain('9.9.9');
    expect(result.output).not.toContain('op-noise');
    expect(api.requests).toEqual([]);
  });

  test('without op or a login, says so and still exits 0', async () => {
    home.cleanup();
    home = createHome({});
    bin = join(home.dir, 'bin');
    mkdirSync(bin);
    symlinkSync(process.execPath, join(bin, 'bun'));

    const result = await runCli(['auth', 'doctor'], { home, api, extraEnv: { PATH: bin } });

    expect(result.exitCode).toBe(0);
    expect(result.output).not.toContain('("op") found on PATH');
    expect(result.output).toContain('1Password CLI ("op") not found');
    expect(result.output).toContain('Not currently authenticated');
  });

  test('an op that fails counts as missing', async () => {
    const opArgs = fakeOp(3);

    const result = await runCli(['auth', 'doctor'], { home, api, extraEnv: { PATH: bin } });

    expect(result.exitCode).toBe(0);
    expect(opArgs()).toBe('--version\n');
    expect(result.output).not.toContain('("op") found on PATH');
  });
});

describe('auth logout', () => {
  test('removes the login and keeps the saved 1Password item and captcha key', async () => {
    const result = await runCli(['auth', 'logout'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Logged out.');
    expect(home.readConfig()).toEqual({ opItem: 'Item Teste', captchaApiKey: 'chave-teste' });
  });

  test('--all removes them too', async () => {
    const result = await runCli(['auth', 'logout', '--all'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(home.readConfig()).toEqual({});
  });
});

describe('update', () => {
  test('refuses a checkout, which updates with git pull', async () => {
    const result = await runCli(['update'], { home, api });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('is not installed globally');
  });
});
