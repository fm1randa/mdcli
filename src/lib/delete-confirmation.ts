import * as readline from 'node:readline';
import { validatePassword } from './api.js';
import { loadUsageSettings, settingOn, type UsageSettingKey } from './usage-settings.js';
import { t } from './i18n/index.js';
import { promptConfirmation } from '../utils/prompt.js';

/** The usage setting "Senha para exclusão de cadastros" (Configurações de utilização → Segurança, mdb.js 57094). */
const DELETE_PASSWORD_SETTING: UsageSettingKey = 'senhaDelecao';

/**
 * Asks before deleting an account, category or tag, as the web's delete dialog does
 * (ExcluirCadastroController, mdb.js 10384-10402). With "Senha para exclusão de cadastros" on,
 * that dialog asks only for the password and deletes only when POST /usuarios/validarSenha
 * accepts it, so the password stands in for the y/N question and
 * --dangerously-skip-confirmation (`skip`) does not skip it: a missing or wrong password
 * throws and nothing is deleted. With the setting off, the y/N question runs unless skipped.
 * `question` builds the y/N text only when it is asked.
 */
export async function confirmDeletion(skip: boolean | undefined, question: () => string | Promise<string>): Promise<boolean> {
  if (settingOn(await loadUsageSettings(), DELETE_PASSWORD_SETTING)) {
    await requireDeletePassword();
    return true;
  }
  if (skip) return true;
  return promptConfirmation(await question());
}

/** The password goes only to the API: it is never kept, logged or quoted in an error. */
async function requireDeletePassword(): Promise<void> {
  const password = await readPassword();
  if (password === '') throw new Error(t('errorDeletePasswordMissing'));
  const valid: unknown = await validatePassword(password);
  if (!valid) throw new Error(t('errorDeletePasswordInvalid'));
}

/**
 * A terminal gets a masked prompt; without one the password is the first line of stdin
 * (never a flag, which would leak through shell history and `ps`). The prompt goes to stderr,
 * so --json output stays clean.
 */
async function readPassword(): Promise<string> {
  if (process.stdin.isTTY) {
    const { password } = await import('@inquirer/prompts');
    return password({ message: t('deletePasswordPrompt').trim(), mask: '*' }, { output: process.stderr });
  }
  process.stderr.write(t('deletePasswordPrompt'));
  return readFirstLine();
}

function readFirstLine(): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  return new Promise((resolve) => {
    let first = '';
    rl.once('line', (line) => {
      first = line;
      rl.close();
    });
    rl.once('close', () => {
      resolve(first);
    });
  });
}
