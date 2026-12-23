import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run, type RunResult } from './run.js';

// A copy of the CLI whose lazy modules a test can break, as a damaged install would (#474).
const ROOT = join(import.meta.dir, '..');
const TABLE = 'src/lib/node_modules/cli-table3/index.js';
let install: string;

function write(path: string, text: string): void {
  mkdirSync(join(install, path, '..'), { recursive: true });
  writeFileSync(join(install, path), text);
}

function cli(...args: string[]): Promise<RunResult> {
  return run([process.execPath, join(install, 'bin/cli.ts'), ...args], {
    cwd: install,
    env: { ...process.env, MDCLI_CONFIG_DIR: join(install, 'config'), MDCLI_LANG: undefined, NO_COLOR: '1' },
  });
}

function brokenInstall(specifier: string): string {
  return `Instalação do mdcli danificada (${specifier}). Reinstale o mdcli. / Broken mdcli installation (${specifier}). Reinstall mdcli.`;
}

describe('a lazy module that does not have the shape its loader checks', () => {
  beforeAll(() => {
    install = mkdtempSync(join(tmpdir(), 'mdcli-broken-install-'));
    symlinkSync(join(ROOT, 'node_modules'), join(install, 'node_modules'));
  });

  beforeEach(() => {
    for (const path of ['bin', 'src']) {
      rmSync(join(install, path), { recursive: true, force: true });
      cpSync(join(ROOT, path), join(install, path), { recursive: true });
    }
    cpSync(join(ROOT, 'package.json'), join(install, 'package.json'));
  });

  afterAll(() => rmSync(install, { recursive: true, force: true }));

  const CATALOGS = [
    { lang: 'pt-BR', specifier: './i18n/pt-BR.js', file: 'src/lib/i18n/pt-BR.ts', name: 'ptBRCatalog', usage: 'Uso:' },
    { lang: 'en', specifier: './i18n/en.js', file: 'src/lib/i18n/en.ts', name: 'enCatalog', usage: 'Usage:' },
  ];

  for (const { lang, specifier, file, name, usage } of CATALOGS) {
    test(`the ${lang} catalog names the module and the fix in both languages`, async () => {
      const intact = await cli('--lang', lang, '--help');
      expect(intact.stdout).toContain(usage);

      for (const text of ['export const other = {};', `export const ${name} = { title: 1 };`]) {
        write(file, text);
        const broken = await cli('--lang', lang, '--help');
        expect(broken.exitCode).toBe(1);
        expect(broken.stderr).toContain(brokenInstall(specifier));
      }
    });
  }

  test('cli-table3 fails the command with the same text', async () => {
    write('config/mdcli.config.json', JSON.stringify({ aliases: { accounts: [], categories: [], tags: [{ id: 501, name: 'trab' }] } }));
    const intact = await cli('tags', 'alias', 'list');
    expect(intact.stdout).toContain('trab');

    write(TABLE, 'module.exports = {};');
    const broken = await cli('tags', 'alias', 'list');
    expect(broken.stderr).toBe(`✗ ${brokenInstall('cli-table3')}\n`);
    expect(broken.exitCode).toBe(1);
  });
});
