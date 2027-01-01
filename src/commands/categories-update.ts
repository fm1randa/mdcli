import chalk from 'chalk';
import { logger } from '../utils/logger.js';
import { exitWithError } from '../utils/action.js';
import { promptConfirmation } from '../utils/prompt.js';
import { fetchCategoryToUpdate, updateCategory } from '../lib/api.js';
import { resolveNewParent } from '../lib/category-parent.js';
import { t } from '../lib/i18n/index.js';
import { parseId } from '../utils/parse.js';
import type { ReadCategory } from '../lib/api/registry-contract.js';

export interface UpdateCategoryOptions {
  name?: string;
  /** The new parent, or false for --no-parent. */
  parent?: string | false;
  active?: boolean;
  inactive?: boolean;
  yes?: boolean;
  json?: boolean;
}

/** The y/N text of a move: entries and goals stay on the category, and totals follow its parent. */
function moveQuestion(category: Pick<ReadCategory, 'id' | 'nome'>, parent: ReadCategory | null): string {
  return parent
    ? t('confirmCategoryMove', category.nome, category.id, parent.nome, parent.id)
    : t('confirmCategoryDetach', category.nome, category.id);
}

export async function updateCategoryAction(id: string, options: UpdateCategoryOptions): Promise<void> {
  const categoryId = parseId(id);
  if (categoryId === undefined) {
    exitWithError(t('errorInvalidCategoryId'));
  }
  if (options.name === undefined && options.parent === undefined && !options.active && !options.inactive) {
    exitWithError(t('errorCategoryNoChanges'));
  }
  if (options.active && options.inactive) {
    exitWithError(t('errorActiveInactiveTogether'));
  }
  if (options.parent !== undefined && options.json && !options.yes) {
    exitWithError(t('errorCategoryMoveRequiresYes'));
  }

  const { existing, items: categories } = await fetchCategoryToUpdate(categoryId);
  if (!existing) {
    exitWithError(t('errorCategoryIdNotFound', categoryId));
  }
  if (!existing.permissoes.acoes.editar) {
    exitWithError(t('errorCategorySystemEdit', existing.nome));
  }

  let status = existing.status;
  if (options.active) status = true;
  if (options.inactive) status = false;

  const currentParent = existing.pai ?? 0;
  let pai: number | string = currentParent;
  if (options.parent !== undefined) {
    const parent = options.parent === false ? null : await resolveNewParent(existing, options.parent, categories);
    if ((parent?.id ?? 0) !== currentParent) {
      if (!options.yes && !(await promptConfirmation(chalk.yellow(moveQuestion(existing, parent))))) {
        logger.info(t('categoryUpdateCancelled'));
        return;
      }
      // The parent ID as a string, as `categories create` sends it: the web uses one dialog for both.
      pai = parent ? String(parent.id) : 0;
    }
  }

  // For subcategories `nome` holds the full "Parent/Child" path; the API
  // expects just the leaf name, which is what `nomeRel` carries.
  const category = await updateCategory(categoryId, {
    ...existing,
    nome: options.name ?? existing.nomeRel,
    pai,
    status,
  });

  if (options.json) {
    console.log(JSON.stringify(category, null, 2));
    return;
  }

  logger.success(t('categoryUpdated', category.nome));
  console.log(`  ${chalk.gray(`${t('labelId')}:`)} ${category.id}`);
  console.log(`  ${chalk.gray(`${t('statusActive')}:`)} ${category.status ? chalk.green(t('yes')) : chalk.gray(t('no'))}`);
}
