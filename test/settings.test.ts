import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, MANUAL_AUTH, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { sessionWithUsage, USAGE_SETTINGS } from './fixtures.js';

// #418: `mdcli settings` reads the account's usage settings ("Configurações de utilização")
// and only reads. #429: like the web, it reads them from the session state (usuario.conta.config,
// mdb.js 49687-49689), never from a GET /usuarios/configuracoes the web does not make.

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/frontend/sessao', sessionWithUsage({ contatosO: true, subcategoriasObr: true }));
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

describe('settings (#418)', () => {
  test('--json prints the whole settings object of the session', async () => {
    const result = await runCli(['settings', '--json'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ ...USAGE_SETTINGS, contatosO: true, subcategoriasObr: true });
  });

  test('the table lists every setting with its value', async () => {
    const result = await runCli(['settings'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(`Usage settings (${Object.keys(USAGE_SETTINGS).length})`);
    expect(result.stdout).toMatch(/contatosO\s+│ true/);
    expect(result.stdout).toMatch(/projetosO\s+│ false/);
    expect(result.stdout).toMatch(/moeda\s+│ 1/);
  });

  test('the table prints a text setting as is, without JSON quotes', async () => {
    api.on('GET /v1/frontend/sessao', sessionWithUsage({ apelido: 'Texto Teste' }));
    const result = await runCli(['settings'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/apelido\s+│ Texto Teste\s+│/);
    expect(result.stdout).not.toContain('"Texto Teste"');
  });

  test('only reads: its one request is the GET of the session state', async () => {
    await runCli(['settings', '--json'], { home, api });

    expect(api.requests.map((r) => `${r.method} ${r.path}`)).toEqual(['GET /v1/frontend/sessao']);
  });

  test('a session without the settings object is an error, not an empty list', async () => {
    api.on('GET /v1/frontend/sessao', { branch: 'app', payload: { ngInit: { usuario: { conta: {} } } } });
    const result = await runCli(['settings', '--json'], { home, api });

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('The session did not carry the usage settings (usuario.conta.config) as an object.');
  });

  test('a session that cannot be read is reported with its own error and nothing is printed', async () => {
    api.fail('GET /v1/frontend/sessao', 500, { message: 'session down' });
    const result = await runCli(['settings', '--json'], { home, api });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(JSON.parse(result.stderr).error).toStartWith('API request failed (GET /v1/frontend/sessao?uid=42): 500');
  });
});
