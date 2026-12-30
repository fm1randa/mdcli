import { readFileSync } from 'node:fs';
import { git } from '../scripts/git.js';
import { directiveLines } from '../scripts/check-eslint-disables.js';

const ROOT = `${import.meta.dir}/..`;

/** The TypeScript files with an eslint-disable comment that names `rule`. A directive inside a string is not one. */
export async function exceptedFiles(rule: string): Promise<string[]> {
  const files = (await git(['ls-files', '*.ts'], ROOT)).split('\n').filter((file) => file !== '');
  return files.filter((file) => {
    const content = readFileSync(`${ROOT}/${file}`, 'utf8');
    if (!content.includes(rule)) return false;
    const lines = content.split('\n');
    return [...directiveLines(content)].some((line) => lines[line - 1]?.includes(rule));
  });
}
