/**
 * A fill rule (regra de preenchimento), as GET /v1/regras?paginate=false lists
 * them: the web app's cadastrosDatasource "regras" (the only one not under
 * /cadastros). nome holds the keywords, comma separated, and may repeat
 * descricao, the text the rule fills in. categoria, conta, contaDestino,
 * plastico and tags are IDs of the account's registry.
 */
export interface Rule {
  id: number;
  nome: string;
  descricao: string;
  /** d = expense, r = income, t = transfer. */
  tipoLancamento: 'd' | 'r' | 't';
  status: boolean;
  /** A boolean in the real API (#450); the web's edit form sends it back untouched. */
  descricaoImportacao: boolean;
  categoria: number | null;
  conta: number | null;
  tags: number[];
  /** The destination account of a transfer rule. */
  contaDestino?: number | null;
  /** The card plastic of a credit card rule. */
  plastico?: number | null;
}

export type RulesResponse = Rule[];

export interface NormalizedRule {
  id: number;
  description: string;
  /** nome split on commas, without descricao, as the web app's rule list shows them. */
  keywords: string[];
  type: 'expense' | 'income' | 'transfer';
  active: boolean;
  importDescription: boolean;
  categoryId: number | null;
  categoryName: string | null;
  accountId: number | null;
  accountName: string | null;
  destinationAccountId: number | null;
  destinationAccountName: string | null;
  plasticId: number | null;
  plasticName: string | null;
  tagIds: number[];
  tagNames: string[];
}
