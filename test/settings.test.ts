import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, MANUAL_AUTH, runCli, startMockApi, type MockApi, type TestHome } from './helpers.js';
import { USAGE_SETTINGS } from './fixtures.js';

// #418: `mdcli settings` reads the account's usage settings ("Configurações de utilização")
// from GET /v1/usuarios/configuracoes and only reads.

let api: MockApi;
let home: TestHome;

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/usuarios/configuracoes', { ...USAGE_SETTINGS, contatosO: true, subcategoriasObr: true });
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

describe('settings (#418)', () => {
  test('the table lists every setting with its value', async () => {
    const result = await runCli(['settings'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(`Usage settings (${Object.keys(USAGE_SETTINGS).length})`);
    expect(result.stdout).toMatch(/contatosO\s+│ true/);
    expect(result.stdout).toMatch(/projetosO\s+│ false/);
    expect(result.stdout).toMatch(/moeda\s+│ 1/);
  });

  test('the table prints a text setting as is, without JSON quotes', async () => {
    api.on('GET /v1/usuarios/configuracoes', { ...USAGE_SETTINGS, apelido: 'Texto Teste' });
    const result = await runCli(['settings'], { home, api });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/apelido\s+│ Texto Teste\s+│/);
    expect(result.stdout).not.toContain('"Texto Teste"');
  });

  test('only reads: its one request is the GET of the settings', async () => {
    await runCli(['settings', '--json'], { home, api });

    expect(api.requests.map((r) => `${r.method} ${r.path}`)).toEqual(['GET /v1/usuarios/configuracoes']);
  });

  test('a body that is not an object is an error, not an empty list', async () => {
    api.on('GET /v1/usuarios/configuracoes', () => Response.json([]));
    const result = await runCli(['settings', '--json'], { home, api });

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('did not answer the usage settings as an object');
  });
});
