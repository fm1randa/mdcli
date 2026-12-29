
import { ptBRCommon } from './catalog/pt-BR/common.js';
import { ptBRAuth } from './catalog/pt-BR/auth.js';
import { ptBRResources } from './catalog/pt-BR/resources.js';
import { ptBREntriesManage } from './catalog/pt-BR/manage.js';
import { ptBREntriesCreate } from './catalog/pt-BR/create.js';
import { ptBREntriesUpdateDelete } from './catalog/pt-BR/update-delete.js';
import { ptBREntriesDelete } from './catalog/pt-BR/delete.js';
import { ptBREntriesSummary } from './catalog/pt-BR/summary.js';
import { ptBREntryLabels } from './catalog/pt-BR/entry-labels.js';
import { ptBREntriesImportOutput } from './catalog/pt-BR/import-output.js';
import { ptBRImport } from './catalog/pt-BR/import.js';
import { ptBRImportFields } from './catalog/pt-BR/import-fields.js';
import { ptBRInternals } from './catalog/pt-BR/internals.js';
import { ptBRBudget } from './catalog/pt-BR/budget.js';
import { ptBRCashFlow } from './catalog/pt-BR/cashflow.js';
import { ptBRGoals } from './catalog/pt-BR/goals.js';
import { ptBRReference } from './catalog/pt-BR/reference.js';

/**
 * The pt-BR catalog. It is the source of truth for the message keys and their
 * parameters: `Catalog` is `typeof ptBRCatalog`, so the en catalog has to match
 * every key and signature, and `t()` only accepts a key that exists here.
 */
export const ptBRCatalog = {
  ...ptBRCommon,
  ...ptBRAuth,
  ...ptBRResources,
  ...ptBREntriesManage,
  ...ptBREntriesCreate,
  ...ptBREntriesUpdateDelete,
  ...ptBREntriesDelete,
  ...ptBREntriesSummary,
  ...ptBREntryLabels,
  ...ptBREntriesImportOutput,
  ...ptBRImport,
  ...ptBRImportFields,
  ...ptBRInternals,
  ...ptBRBudget,
  ...ptBRCashFlow,
  ...ptBRGoals,
  ...ptBRReference,
};
