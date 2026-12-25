import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, TAGS_RESPONSE } from './fixtures.js';
import { createHome, MANUAL_AUTH, mutations, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { candidate, CONNECTIONS, mockStatement, SINCE } from './import-harness.js';

// The --plan format `entries import run --help` prints, run against the real reader (#500).
// Fictional ids. The statement row and the Entries are the ones the help example names.
let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/integracao/connections', CONNECTIONS);
  api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/cadastros/tags', TAGS_RESPONSE);
  api.on('GET /v1/lancamentos/duplicidade', {});
  mockStatement(api, [{ integrationId: '1a2b3c4d-1111-4000-8000-000000000001', descricao: 'Padaria Ficticia', valor: -12.34, data: '2026-10-07', moeda: 1 }]);
  const entry = candidate({ id: 12345, descricao: 'Padaria', valor: -12.34, dataPrevista: '2026-10-07' });
  api.on('GET /v2/lancamentos', { list: [entry], meta: { total: 1, page: 1, pageSize: 500 } });
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

async function help(lang: string): Promise<string> {
  const result = await runCli(['--lang', lang, 'entries', 'import', 'run', '--help'], { home, api });
  expect(result.exitCode).toBe(0);
  return result.stdout;
}

function dryRun(plan: string, name = 'plan.json') {
  const path = join(home.dir, name);
  writeFileSync(path, plan);
  return runCli(['entries', 'import', 'run', '-a', '201', '--since', SINCE, '--notes-from-description', '--plan', path, '--dry-run', '--json'], { home, api });
}

/** The only JSON line of the help. */
function exampleOf(text: string): string {
  const lines = text.split('\n').map((line) => line.trim()).filter((line) => line.startsWith('{'));
  expect(lines).toHaveLength(1);
  return lines.join('');
}

/** The keys the help's row for `action` names, without the "(required)" mark. */
function keysOf(text: string, action: string): string[] {
  const row = text.split('\n').find((line) => new RegExp(`^ {2}${action} {2,}`).test(line));
  const keys = row?.trim().slice(action.length).trim() ?? '';
  return keys === '-' ? [] : keys.split(', ').map((key) => key.replace(/ \(.*\)$/, ''));
}

/** A key only some actions take: a value for it, and the refusal of the others (--json escapes the quotes). */
const GUARDED = [
  { key: 'entry', value: 12345, refusal: 'entry\\" only applies to conciliate' },
  { key: 'entries', value: [12345, 12346], refusal: 'entries\\" only applies to conciliate' },
  { key: 'notes', value: 'Presente', refusal: 'only import and conciliate take notes' },
  { key: 'tags', value: [], refusal: 'only import takes tags' },
];

const ROWS: { action: string; keys: string[] }[] = [
  { action: 'import', keys: ['category', 'value', 'description', 'transferAccount', 'notes', 'tags'] },
  { action: 'skip', keys: [] },
  { action: 'reject', keys: [] },
  { action: 'conciliate', keys: ['entry', 'entries', 'notes'] },
];

describe('entries import run --help: the --plan format', () => {
  for (const lang of ['pt-BR', 'en']) {
    test(`the ${lang} example is a plan the run accepts`, async () => {
      const result = await dryRun(exampleOf(await help(lang)));

      expect(result.stderr).toBe('');
      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout).conciliated).toMatchObject([{ entryId: 12345 }]);
      expect(mutations(api)).toHaveLength(0);
    });
  }

  for (const { action, keys } of ROWS) {
    test(`the ${action} row names the keys the reader takes for it`, async () => {
      expect(keysOf(await help('en'), action)).toEqual(keys);

      const refused = await Promise.all(GUARDED.map(async ({ key, value, refusal }) => {
        const row = { id: '1a2b3c4d', action, category: 10, [key]: value };
        const { stderr } = await dryRun(JSON.stringify({ transactions: [row] }), `${key}.json`);
        return stderr.includes(refusal) ? [key] : [];
      }));
      expect(refused.flat()).toEqual(GUARDED.map(({ key }) => key).filter((key) => !keys.includes(key)));
    });
  }
});
