import { Command } from 'commander';
import chalk from 'chalk';
import { logger } from '../utils/logger.js';
import { action, exitWithError } from '../utils/action.js';
import { confirmDeletion } from '../lib/delete-confirmation.js';
import {
  fetchCategories,
  normalizeCategories,
  createCategory,
  deleteCategory,
} from '../lib/api.js';
import { buildAliasCommand } from './alias.js';
import { updateCategoryAction } from './categories-update.js';
import { resolveReferenceOrThrow } from '../lib/reference.js';
import { t } from '../lib/i18n/index.js';
import type { ReadCategory } from '../lib/api/registry-contract.js';
import { knownOrFail } from '../lib/unknown-value.js';
import { parseId } from '../utils/parse.js';
import { cell } from '../utils/text.js';
import { newTable } from '../utils/table.js';

const TYPE_CODES = { expense: 'd', income: 'r', transfer: 't' } as const;
type CategoryTypeName = keyof typeof TYPE_CODES;

function isTypeName(value: string): value is CategoryTypeName {
  return value in TYPE_CODES;
}

function parseTypeName(input: string): CategoryTypeName | null {
  const normalized = input.toLowerCase();
  return isTypeName(normalized) ? normalized : null;
}


/** A category a write points at (--parent, --move-to): src/lib/reference.ts refuses an inactive one. */
function resolveCategory(input: string, categories: ReadCategory[]): Promise<ReadCategory> {
  return resolveReferenceOrThrow('categories', input, 'write', categories);
}

function formatType(type: string): string {
  const colors: Record<string, typeof chalk.red> = {
    expense: chalk.red,
    income: chalk.green,
    transfer: chalk.blue,
  };
  const labels: Record<string, () => string> = {
    expense: () => t('typeExpense'),
    income: () => t('typeIncome'),
    transfer: () => t('typeTransfer'),
  };
  return (colors[type] ?? chalk.white)(labels[type]?.() ?? type);
}

function formatBoolean(value: boolean): string {
  return value ? chalk.green('✓') : chalk.gray('✗');
}

async function listAction(options: { json?: boolean; active?: boolean; type?: string }): Promise<void> {
  let typeFilter: CategoryTypeName | undefined;
  if (options.type !== undefined) {
    const parsed = parseTypeName(options.type);
    if (parsed === null) {
      exitWithError(t('errorInvalidCategoryType', options.type));
    }
    typeFilter = parsed;
  }

  const response = await fetchCategories();
  let categories = normalizeCategories(response);

  if (options.active) {
    categories = categories.filter((c) => c.active);
  }

  if (typeFilter) {
    categories = categories.filter((c) => c.type === typeFilter);
  }

  if (options.json) {
    console.log(JSON.stringify(categories, null, 2));
    return;
  }

  const table = newTable({
    head: [t('labelId'), t('labelName'), t('labelType'), t('statusActive'), t('labelSystem')],
    style: { head: ['cyan'] },
  });

  for (const cat of categories) {
    table.push([
      cat.id.toString(),
      cat.name,
      formatType(cat.type),
      formatBoolean(cat.active),
      cell(cat.system, formatBoolean),
    ]);
  }

  logger.header(t('categoriesHeader', categories.length));
  console.log(table.toString());
}

export const categoriesCommand = new Command('categories')
  .description(t('categoriesManageDescription'));

categoriesCommand
  .command('list')
  .description(t('categoriesListDescription'))
  .option('--json', t('jsonOption'))
  .option('--active', t('categoriesActiveOnlyOption'))
  .option('-t, --type <type>', t('categoriesListTypeOption'))
  .action(action(listAction));

interface CreateCategoryOptions {
  name: string;
  type?: string;
  parent?: string;
  json?: boolean;
}

async function createCategoryAction(options: CreateCategoryOptions): Promise<void> {
  if (!options.type && !options.parent) {
    exitWithError(t('errorCategoryTypeRequired'));
  }

  let tipo: 'd' | 'r' | undefined;
  if (options.type) {
    const typeName = parseTypeName(options.type);
    if (typeName !== 'expense' && typeName !== 'income') {
      exitWithError(t('errorInvalidCategoryTypeParent', options.type));
    }
    tipo = TYPE_CODES[typeName];
  }

  let parent: ReadCategory | undefined;
  if (options.parent) {
    parent = await resolveCategory(options.parent, (await fetchCategories()).items);
    if (parent.tipo === 't') {
      exitWithError(t('errorTransferCategorySubcategory'));
    }
    if (tipo && tipo !== parent.tipo) {
      exitWithError(t('errorCategoryTypeMismatch'));
    }
    tipo = parent.tipo;
  }

  if (!tipo) {
    exitWithError(t('errorCategoryTypeUndetermined'));
  }

  const category = await createCategory({
    nome: options.name,
    nomeRel: '',
    tipo,
    pai: parent ? String(parent.id) : 0,
  });

  if (options.json) {
    console.log(JSON.stringify(category, null, 2));
    return;
  }

  logger.success(t('categoryCreated', category.nome));
  console.log(`  ${chalk.gray(`${t('labelId')}:`)} ${category.id}`);
}

categoriesCommand
  .command('create')
  .description(t('categoriesCreateDescription'))
  .requiredOption('-n, --name <name>', t('categoriesCreateNameOption'))
  .option('-t, --type <type>', t('categoriesCreateTypeOption'))
  .option('-p, --parent <category>', t('categoriesCreateParentOption'))
  .option('--json', t('jsonOption'))
  .action(action(createCategoryAction));

categoriesCommand
  .command('update <id>')
  .description(t('categoriesUpdateDescription'))
  .option('-n, --name <name>', t('categoriesUpdateNameOption'))
  .option('-p, --parent <category>', t('categoriesUpdateParentOption'))
  .option('--no-parent', t('categoriesUpdateNoParentOption'))
  .option('--active', t('categoriesUpdateActiveOption'))
  .option('--inactive', t('categoriesUpdateInactiveOption'))
  .option('--yes', t('categoriesUpdateYesOption'))
  .option('--json', t('jsonOption'))
  .action(action(updateCategoryAction));

interface DeleteCategoryOptions {
  moveTo: string;
  dangerouslySkipConfirmation?: boolean;
  json?: boolean;
}

async function deleteCategoryAction(id: string, options: DeleteCategoryOptions): Promise<void> {
  const categoryId = parseId(id);
  if (categoryId === undefined) {
    exitWithError(t('errorInvalidCategoryId'));
  }

  const categories = (await fetchCategories()).items;
  const category = categories.find((c) => c.id === categoryId);
  if (!category) {
    exitWithError(t('errorCategoryIdNotFound', categoryId));
  }
  if (!knownOrFail(category.permissoes).acoes.excluir) {
    exitWithError(t('errorCategorySystemDelete', category.nome));
  }
  if (categories.some((c) => c.pai === categoryId)) {
    exitWithError(t('errorCategoryHasChildren', category.nome));
  }

  const destination = await resolveCategory(options.moveTo, categories);
  if (destination.id === categoryId) {
    exitWithError(t('errorMoveToSameCategory'));
  }
  if (destination.tipo !== category.tipo) {
    exitWithError(t('errorMoveToSameType', category.nome));
  }

  const confirmed = await confirmDeletion(options.dangerouslySkipConfirmation, () =>
    chalk.red(t('confirmDeleteCategory', category.nome, categoryId, destination.nome))
  );
  if (!confirmed) {
    logger.info(t('deletionCancelled'));
    return;
  }

  await deleteCategory(categoryId, destination.id);

  if (options.json) {
    console.log(JSON.stringify({ deleted: true, id: categoryId, movedTo: destination.id }, null, 2));
    return;
  }

  logger.success(t('categoryDeleted', categoryId, destination.nome));
}

categoriesCommand
  .command('delete <id>')
  .description(t('categoriesDeleteDescription'))
  .requiredOption('--move-to <category>', t('categoriesDeleteMoveToOption'))
  .option('--dangerously-skip-confirmation', t('skipConfirmationOption'))
  .option('--json', t('jsonOption'))
  .action(action(deleteCategoryAction));

buildAliasCommand(categoriesCommand, 'categories');
