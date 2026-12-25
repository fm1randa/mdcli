import { describe, expect, test } from 'bun:test';
import { git } from '../scripts/git.js';
import { warmEslint } from './eslint-shared.js';

const ROOT = `${import.meta.dir}/..`;
const eslint = await warmEslint();

async function hits(code: string, filePath: string): Promise<number[]> {
  const [result] = await eslint.lintText(code, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId === 'no-restricted-syntax' ? [m.line] : []));
}

// main when #429 was filed: the usage settings came from a GET /v1/usuarios/configuracoes the web
// never makes, and two other modules read usuario.conta.config by hand.
const BEFORE = '56b6c52';
const COPIES: Record<string, number[]> = {
  'src/lib/api/settings.ts': [10],
  'src/lib/entries-preferences.ts': [24],
  'src/commands/entries/import/preferences.ts': [74],
};

describe('reading the usage settings outside src/lib/usage-settings.ts', () => {
  for (const [path, lines] of Object.entries(COPIES)) {
    test(`fails lint on every copy ${path} carried at ${BEFORE}`, async () => {
      expect(await hits(await git(['show', `${BEFORE}:${path}`], ROOT), path)).toEqual(lines);
    });
  }

  test('fails each syntactic form of the session read and of the endpoint, outside and inside the API client', async () => {
    const reader = [
      "import { asRecord } from './payload.js';",
      'declare const config: { usuario?: { conta?: { config?: unknown } } };',
      'export const direct = config.usuario?.conta?.config;',
      'export const plain = config.usuario!.conta!.config;',
      'export const wrapped = asRecord(asRecord(config.usuario)?.conta)?.config;',
      "export const endpoint = '/v1/usuarios/configuracoes';",
      'export const built = (v: number) => `/v${v}/usuarios/configuracoes`;',
    ].join('\n');
    expect(await hits(reader, 'src/lib/entries-preferences.ts')).toEqual([3, 4, 5, 6, 7]);
    expect(await hits(reader, 'src/lib/api/settings.ts')).toEqual([3, 4, 5, 6, 7]);
  });

  test('passes in the owner, and on the other config reads and on validarSenha', async () => {
    const owner = await git(['show', 'HEAD:src/lib/usage-settings.ts'], ROOT);
    expect(owner).toContain('asRecord(asRecord(asRecord(config.usuario)?.conta)?.config)');
    expect(await hits(owner, 'src/lib/usage-settings.ts')).toEqual([]);
    const others = [
      "import { asRecord } from './payload.js';",
      'declare const config: { usuario?: { config?: { mdweb?: unknown } } };',
      'declare const entry: { conta: number; config?: unknown };',
      'export const mdweb = asRecord(asRecord(config.usuario)?.config)?.mdweb;',
      'export const account = entry.conta;',
      'export const entryConfig = entry.config;',
      "export const validate = '/v1/usuarios/validarSenha';",
    ].join('\n');
    expect(await hits(others, 'src/lib/entries-preferences.ts')).toEqual([]);
  });
});
