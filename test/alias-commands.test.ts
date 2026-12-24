import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, MANUAL_AUTH, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

/** Runs the CLI, requires success and returns its stdout. */
async function cli(args: string[]): Promise<string> {
  const result = await runCli(args, { home, api });
  expect(result.exitCode, result.stderr).toBe(0);
  return result.stdout;
}

// The tags round-trip is in tags.test.ts.
describe('accounts and categories alias', () => {
  test('accounts: add / list / update / rm write only the account aliases', async () => {
    await cli(['accounts', 'alias', 'add', '--id', '201', '--name', 'conta']);
    expect(JSON.parse(await cli(['accounts', 'alias', 'list', '--json']))).toEqual([{ id: 201, name: 'conta' }]);

    await cli(['accounts', 'alias', 'update', '--id', '201', '--name', 'principal']);
    expect(home.readConfig().aliases).toEqual({ accounts: [{ id: 201, name: 'principal' }], categories: [], tags: [] });

    await cli(['accounts', 'alias', 'rm', '--name', 'principal']);
    expect(home.readConfig().aliases?.accounts).toEqual([]);
  });

  test('categories: add / list / update / rm write only the category aliases', async () => {
    await cli(['categories', 'alias', 'add', '--id', '301', '--name', 'comida']);
    expect(JSON.parse(await cli(['categories', 'alias', 'list', '--json']))).toEqual([{ id: 301, name: 'comida' }]);

    await cli(['categories', 'alias', 'update', '--id', '301', '--name', 'mercado']);
    expect(home.readConfig().aliases).toEqual({ accounts: [], categories: [{ id: 301, name: 'mercado' }], tags: [] });

    await cli(['categories', 'alias', 'rm', '--id', '301']);
    expect(home.readConfig().aliases?.categories).toEqual([]);
  });
});
