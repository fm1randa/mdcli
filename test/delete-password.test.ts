import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHome, KEY, MANUAL_AUTH, mutations, offContract, runCli, runCliInTerminal, startMockApi, type MockApi, type RecordedRequest, type TestHome } from './helpers.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, sessionWithUsage, TAGS_RESPONSE } from './fixtures.js';

// "Senha para exclusão de cadastros" (usage setting senhaDelecao) on: the web's delete dialog
// asks only for the password and deletes only when POST /usuarios/validarSenha accepts it
// (mdb.js 10384-10402). The setting comes from the session state, as the web reads it (#429).
// Synthetic password.
const PASSWORD = 'senha-de-teste';

let api: MockApi;
let home: TestHome;

function isPassword(req: RecordedRequest): boolean {
  return typeof req.body === 'object' && req.body !== null && 'senha' in req.body && req.body.senha === PASSWORD;
}

function calls(): string[] {
  return mutations(api).map((r) => `${r.method} ${r.path}`);
}

beforeEach(() => {
  api = startMockApi();
  api.on('GET /v1/frontend/sessao', sessionWithUsage({ senhaDelecao: true }));
  api.on('POST /v1/usuarios/validarSenha', isPassword);
  api.on('GET /v1/cadastros/contas', ACCOUNTS_RESPONSE);
  api.on('GET /v1/cadastros/categorias', CATEGORIES_RESPONSE);
  api.on('GET /v1/cadastros/tags', TAGS_RESPONSE);
  api.on('DELETE /v1/cadastros/contas/201', null);
  api.on('DELETE /v1/cadastros/categorias/11', null);
  api.on('DELETE /v1/cadastros/tags/501', null);
  home = createHome(MANUAL_AUTH);
});

afterEach(() => {
  api.stop();
  home.cleanup();
});

describe('delete with the deletion password setting on', () => {
  test('tags delete validates the password read from stdin, then deletes without the y/N question', async () => {
    const result = await runCli(['tags', 'delete', '501'], { home, api, stdin: `${PASSWORD}\n` });

    expect(result.exitCode).toBe(0);
    expect(calls()).toEqual(['POST /v1/usuarios/validarSenha', 'DELETE /v1/cadastros/tags/501']);
    expect(mutations(api)[0].body).toEqual({ senha: PASSWORD });
    expect(result.output).toContain('Meu Dinheiro password (required to delete records)');
    expect(result.output).not.toContain('(y/N)');
    expect(result.output).not.toContain(PASSWORD);
    expect(JSON.stringify(home.readConfig())).not.toContain(PASSWORD);
  });

  test('a wrong password refuses even with --dangerously-skip-confirmation, and nothing is deleted', async () => {
    const result = await runCli(['tags', 'delete', '501', '--dangerously-skip-confirmation'], { home, api, stdin: 'errada\n' });

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('Invalid password. Nothing was deleted.');
    expect(calls()).toEqual(['POST /v1/usuarios/validarSenha']);
    expect(mutations(api)[0].body).toEqual({ senha: 'errada' });
  });

  // The web deletes only on a truthy answer (mdb.js 10384-10402): an empty one is a refusal too.
  test.each([['null', null], ['0', 0]])('an answer of %s from the password check deletes nothing', async (_name, answer) => {
    api.on('POST /v1/usuarios/validarSenha', offContract(answer));

    const result = await runCli(['tags', 'delete', '501'], { home, api, stdin: `${PASSWORD}\n` });

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('Invalid password. Nothing was deleted.');
    expect(calls()).toEqual(['POST /v1/usuarios/validarSenha']);
  });

  test('no password on stdin refuses before asking the API, even with --dangerously-skip-confirmation', async () => {
    const result = await runCli(['accounts', 'delete', '201', '--dangerously-skip-confirmation'], { home, api, stdin: '' });

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('enter the password to delete');
    expect(calls()).toEqual([]);
  });

  test('accounts delete --json reports a wrong password as a JSON error, without the password', async () => {
    const result = await runCli(['accounts', 'delete', '201', '--json'], { home, api, stdin: `${PASSWORD}x\n` });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain(JSON.stringify({ error: 'Invalid password. Nothing was deleted.' }));
    expect(result.output).not.toContain(`${PASSWORD}x`);
    expect(mutations(api)[0].body).toEqual({ senha: `${PASSWORD}x` });
    expect(calls()).toEqual(['POST /v1/usuarios/validarSenha']);
  });

  test('categories delete with the right password moves the entries and deletes', async () => {
    const result = await runCli(
      ['categories', 'delete', '11', '--move-to', 'Outros', '--dangerously-skip-confirmation', '--json'],
      { home, api, stdin: `${PASSWORD}\n` },
    );

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ deleted: true, id: 11, movedTo: 40 });
    expect(calls()).toEqual(['POST /v1/usuarios/validarSenha', 'DELETE /v1/cadastros/categorias/11']);
  });

  test('on a terminal the password prompt is masked and never echoed', async () => {
    const result = await runCliInTerminal(['tags', 'delete', '501'], { home, api }, [
      { waitFor: 'Meu Dinheiro password (required to delete records)', send: `${PASSWORD}${KEY.enter}` },
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.output).toContain('*'.repeat(PASSWORD.length));
    expect(result.output).not.toContain(PASSWORD);
    expect(mutations(api)[0].body).toEqual({ senha: PASSWORD });
    expect(calls()).toEqual(['POST /v1/usuarios/validarSenha', 'DELETE /v1/cadastros/tags/501']);
  });
});
