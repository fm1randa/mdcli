import type { ReadCategory } from './api/registry-contract.js';
import { resolveReferenceOrThrow } from './reference.js';
import { t } from './i18n/index.js';

/**
 * The parent `input` names for `category`, or an Error for one the web's "Subcategoria de" does not
 * offer (categoriasPai, mdb.js 7203-7212): it lists the other top-level categories of the same type,
 * and nothing when the category has subcategories. So the tree stays two levels deep, with no cycle.
 */
export async function resolveNewParent(category: Pick<ReadCategory, 'id' | 'nome' | 'tipo'>, input: string, categories: ReadCategory[]): Promise<ReadCategory> {
  const parent = await resolveReferenceOrThrow('categories', input, 'write', categories);
  if (parent.id === category.id) throw new Error(t('errorCategoryParentSelf'));
  if (categories.some((other) => other.pai === category.id)) {
    throw new Error(t('errorCategoryParentHasChildren', category.nome));
  }
  if (parent.pai) throw new Error(t('errorCategoryParentIsChild', parent.nome));
  if (parent.tipo === 't') throw new Error(t('errorTransferCategorySubcategory'));
  if (parent.tipo !== category.tipo) throw new Error(t('errorCategoryParentType', category.nome));
  return parent;
}
