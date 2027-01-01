import type { WithNulls } from './api.js';
import type { RecordName } from './record-name.js';

interface CategoryDfcDre {
  id: number;
  tipo: string[];
  label: string;
}

interface CategoryMeta {
  dfc: CategoryDfcDre[];
  dre: CategoryDfcDre[];
}

/** The web's permission test: the value is in the list ("in") or not in it ("nin"). */
interface PermissionCondition<T> {
  c: 'in' | 'nin';
  v: T[];
}

/** The accounts an Entry of the category accepts, by account type. */
interface AccountCondition {
  tipo?: PermissionCondition<string>;
  tipoInvestimento?: PermissionCondition<number>;
}

interface CategoryPermissions {
  visivel: boolean;
  acoes: {
    editar: boolean;
    excluir: boolean;
  };
  lancamento?: {
    tipo?: PermissionCondition<string>;
    conta?: AccountCondition;
    contaOrigem?: AccountCondition;
    contaDestino?: AccountCondition;
  } | null;
}

export interface Category {
  id: number;
  nome: RecordName;
  nomeRel: string;
  tipo: 'd' | 'r' | 't';
  status: boolean;
  permissoes: CategoryPermissions;
  _ordenacao: string;
  sistema: boolean;
  tipoL?: number;
  /** Parent category ID. Absent on top-level categories. */
  pai?: number;
}

export interface CategoriesResponse {
  meta: CategoryMeta;
  items: Category[];
}

export interface CreateCategoryPayload {
  nome: string;
  nomeRel: string;
  tipo: 'd' | 'r';
  /** 0 for a top-level category; the web app sends the parent ID as a string. */
  pai: number | string;
}

export type UpdateCategoryPayload = Omit<WithNulls<Category>, 'pai'> & Pick<CreateCategoryPayload, 'pai'>;

export interface NormalizedCategory {
  id: number;
  name: string;
  type: 'expense' | 'income' | 'transfer';
  active: boolean;
  system: boolean;
  /** Parent category ID; null on a top-level category. */
  parent: number | null;
}
