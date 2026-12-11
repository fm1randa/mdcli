import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, MANUAL_AUTH, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, CREDIT_CARD_ACCOUNT, EMPTY_ENTRIES_RESPONSE, TAGS_RESPONSE } from './fixtures.js';

// A comma-separated list of references (`--tag`, `--category`, `--tags`) goes
// through resolveReferenceListOrThrow in src/lib/reference.ts (#393). Two of its
// behaviors had no test and survived a mutant (#399): each item is trimmed, and
// every unknown item is named in one refusal instead of stopping at the first.
let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  // Without a card, entries list reads no invoice.
  const items = ACCOUNTS_RESPONSE.items.filter((account) => account.id !== CREDIT_CARD_ACCOUNT.id);
  api.on('GET /v1/cadastros/contas', { ...ACCOUNTS_RESPONSE, items });
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/cadastros/tags', TAGS_RESPONSE);
  api.on('GET /v2/lancamentos', EMPTY_ENTRIES_RESPONSE);
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

function entriesQueries(): URLSearchParams[] {
  return api.requests.filter((r) => r.method === 'GET' && r.path === '/v2/lancamentos').map((r) => r.query);
}

describe('a comma-separated reference list', () => {
  test('trims the space around each item before it resolves it', async () => {
    const result = await runCli(['entries', 'list', '--tag', ' Trabalho , 502 ', '--json'], { home, api });
    expect(result.exitCode, result.output).toBe(0);
    const tags = entriesQueries().map((query) => query.get('tags'));
    expect(tags.length).toBeGreaterThan(0);
    expect(new Set(tags)).toEqual(new Set(['{"ids":["501","502"]}']));
  });

  test('names every unknown item in one refusal, trimmed, and reads no entry', async () => {
    const result = await runCli(['entries', 'list', '--tag', 'Trabalho, Nada , 999', '--json'], { home, api });
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stderr)).toEqual({ error: 'No tag matches "Nada", "999". See: mdcli tags list' });
    expect(entriesQueries()).toEqual([]);
  });
});
