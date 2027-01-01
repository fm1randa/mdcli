import type {
  Account,
  AccountBalancesResponse,
  AccountsResponse,
  BankStatementResponse,
  CardFutureResponse,
  BudgetGoalRow,
  CardInvoiceResponse,
  CardPlastic,
  CashFlowBalanceRow,
  CashFlowMovementRow,
  CategoriesResponse,
  CategoryEvolutionSumRow,
  CloseInvoiceResponse,
  Category,
  ConnectionsResponse,
  CreateEntryResponse,
  CreateTagResponse,
  Currency,
  EntriesResponse,
  Entry,
  FirstInvoiceResponse,
  Rule,
  RulesResponse,
  SavingsGoal,
  SyncRequestResponse,
  TagsResponse,
} from '../src/types/index.js';
import type { SessionResponse } from './fixtures.js';

/**
 * A row of an invoice projection (GET /v2/lancamentos with faturas: true): the
 * API sends it with no id, which Entry does not allow; normalizeEntry reads it
 * as invoice:<card>.
 */
export type InvoiceProjection = Omit<Entry, 'id'> & { projecaoFatura: number };

/** The one reconciled row the API sends in place of the Entries a Group linked: its id is text, `<number>GL<date>` (#554). */
export type GroupRow = Omit<Entry, 'id'> & { id: string };

/** GET /v2/lancamentos: Entries, and the invoice projections and grouped rows among them. */
export type EntriesPage = Omit<EntriesResponse, 'list'> & { list: Array<Entry | InvoiceProjection | GroupRow> };

/**
 * The body each API route answers, keyed by "METHOD /path" (no /api prefix, no
 * query string), with the response type src/lib/api.ts reads. The test mock
 * (`api.on`) and scripts/mock-*.ts (`json`) take their payloads through it, so
 * tsc refuses a fixture the real API could not send. `null` is an empty answer
 * (204). A route the CLI reads as `unknown` stays `unknown` here: nothing
 * checks its fixtures.
 */
export interface ApiResponses {
  'GET /v1/frontend/sessao': SessionResponse;
  'GET /v1/cadastros/contas': AccountsResponse;
  'POST /v1/cadastros/contas': Account;
  'GET /v1/cadastros/contas/moedas': Currency[];
  [route: `PUT /v1/cadastros/contas/${number}`]: Account;
  [route: `DELETE /v1/cadastros/contas/${number}`]: null;
  'GET /v1/cadastros/categorias': CategoriesResponse;
  'POST /v1/cadastros/categorias': Category;
  [route: `PUT /v1/cadastros/categorias/${number}`]: Category;
  [route: `DELETE /v1/cadastros/categorias/${number}`]: null;
  'GET /v1/cadastros/tags': TagsResponse;
  'POST /v1/cadastros/tags': CreateTagResponse;
  [route: `PUT /v1/cadastros/tags/${number}`]: CreateTagResponse;
  [route: `DELETE /v1/cadastros/tags/${number}`]: null;
  'GET /v1/cadastros/plasticos': CardPlastic[];
  'GET /v1/regras': RulesResponse;
  /** The rule saved; the CLI does not read the answer (#450). */
  [route: `PUT /v1/regras/${number}`]: Rule;
  /** Whether `senha` is the account's password; the web deletes only on a truthy answer. */
  'POST /v1/usuarios/validarSenha': boolean;
  'GET /v1/integracao/connections': ConnectionsResponse;
  [route: `GET /v1/integracao/account/${number}/transactions`]: BankStatementResponse;
  [route: `PUT /v1/integracao/connection/update/${number}`]: SyncRequestResponse | null;
  'POST /v1/integracao/transactions/markImported': unknown;
  'GET /v2/lancamentos': EntriesPage | AccountBalancesResponse | { sum: CategoryEvolutionSumRow[] };
  'GET /v2/lancamentos/relatorios/fluxo_caixa': { sum: CashFlowBalanceRow[] | CashFlowMovementRow[] };
  'GET /v2/lancamentos/metasorcamento': BudgetGoalRow[];
  /** The web save. The CLI does not read the success body. */
  'POST /v1/metas/orcamento': unknown;
  'GET /v1/metas/economia': SavingsGoal[];
  [route: `GET /v1/metas/economia/${number}/lancamentos`]: Entry[];
  [route: `GET /v1/metas/economia/${number}/saldo`]: number;
  'GET /v1/lancamentos/duplicidade': unknown;
  'POST /v1/lancamentos': CreateEntryResponse;
  [route: `GET /v1/lancamentos/${number}`]: Entry;
  [route: `PUT /v1/lancamentos/${number}`]: CreateEntryResponse;
  [route: `DELETE /v1/lancamentos/${number}`]: null;
  'POST /v1/lancamentos/conciliacao': unknown;
  'POST /v1/lancamentos/importar': unknown;
  'POST /v1/smartmatch/ai': unknown;
  [route: `GET /v1/cartoes/${number}/primeiraFatura`]: FirstInvoiceResponse | null;
  [route: `GET /v1/cartoes/${number}/fatura/${string}`]: CardInvoiceResponse;
  [route: `GET /v1/cartoes/${number}/parcelasFuturas`]: CardFutureResponse;
  [route: `POST /v1/cartoes/${number}/pagar`]: CloseInvoiceResponse;
  /** The web's reopen; the CLI does not read the answer. */
  [route: `POST /v1/cartoes/${number}/reabrir`]: unknown;
}

export type ApiRoute = keyof ApiResponses;
