import type {
  AccountsResponse, BankStatementResponse, CardFutureResponse, CardInvoiceResponse, CardPlastic, CategoriesResponse, ConnectionsResponse, Currency,
  EntriesResponse, Entry, SavingsGoal, TagsResponse,
} from '../../types/index.js';
import type { BudgetGoalRow } from '../../types/budget.js';
import { request } from './request.js';

/**
 * The GET endpoints whose answer still gets its type with no check. The endpoint decides the type, so
 * no caller picks one (JAR-058). Only remove from this list: a new read asks request('GET', …) for
 * `unknown` and decodes it with a Contract (src/lib/api/contract.ts).
 */
interface UncheckedAnswers {
  '/v1/cadastros/categorias?meta=true&paginate=false': CategoriesResponse;
  '/v1/cadastros/contas?meta=true&paginate=false': AccountsResponse;
  '/v1/cadastros/contas/moedas': Currency[];
  '/v1/cadastros/plasticos?paginate=false': CardPlastic[];
  '/v1/cadastros/tags?paginate=false': TagsResponse;
  '/v1/integracao/connections': ConnectionsResponse;
  '/v1/metas/economia': SavingsGoal[];
  [statement: `/v1/integracao/account/${number}/transactions?${string}`]: BankStatementResponse;
  [invoice: `/v1/cartoes/${number}/fatura/${string}`]: CardInvoiceResponse;
  [installments: `/v1/cartoes/${number}/parcelasFuturas?${string}`]: CardFutureResponse;
  [entries: `/v2/lancamentos?${string}`]: EntriesResponse;
  [budget: `/v2/lancamentos/metasorcamento?${string}`]: BudgetGoalRow[];
  [goalEntries: `/v1/metas/economia/${number}/lancamentos?${string}`]: Entry[];
  [goalBalance: `/v1/metas/economia/${number}/saldo?${string}`]: number;
}

// eslint-disable-next-line local/no-generic-cast -- E is the endpoint, not a type the caller picks: UncheckedAnswers names the answer of each one.
export function readUnchecked<E extends keyof UncheckedAnswers>(endpoint: E): Promise<UncheckedAnswers[E]>;
export function readUnchecked(endpoint: string): Promise<unknown> {
  return request('GET', endpoint);
}
