// Local HTTP server that mimics the Meu Dinheiro API for scripts/verify.sh.
// Uses the same fixtures as the unit tests; never touches the real API.
import type { Account, AccountsResponse, CategoriesResponse, Category, TagsResponse } from '../src/types/index.js';
import { BUDGET_EXTRA_CATEGORIES } from '../test/budget-fixtures.js';
import { ACCOUNTS_RESPONSE, CATEGORIES_RESPONSE, CREDIT_CARD_ACCOUNT, CURRENCIES_RESPONSE, SAVINGS_ACCOUNT, TAGS_RESPONSE, category } from '../test/fixtures.js';
import { plasticsRoute } from './mock-plastics.js';
import { rulesRoute } from './mock-rules.js';
import { validatePasswordRoute } from './mock-settings.js';
import { ENTRIES_PATH, entriesListRoute, entriesRoute } from './mock-entries.js';
import { badRequest, idOf, json, latestRelease, notFound, readJsonBody, requiredNumber, unauthorized } from './mock-http.js';
import { connectionsRoute, recordMockRequest, withConnection } from './mock-connections.js';
import { importRoute, withRecentStatement } from './mock-import.js';
import { importCommitRoute } from './mock-import-commit.js';
import { balancesRoute } from './mock-balances.js';
import { budgetRoute } from './mock-budget.js';
import { categoryEvolutionRoute, isCategoryEvolution } from './mock-category-evolution.js';
import { CASH_FLOW_PATH, cashFlowRoute } from './mock-cash-flow.js';
import { GOALS_PATH, goalsRoute, withSavingsGoals } from './mock-goals.js';
import { cardsRoute } from './mock-cards.js';
import { sessionRoute } from './mock-session.js';
import { CLOSED_INVOICE_CARD } from './mock-closed-invoice.js';
import { invoicePaymentRoute, PAYMENT_CARD, PIX_ACCOUNT } from './mock-invoice-payment.js';

// GitHub "latest release" endpoint used by the self-updater (no auth).
const MOCK_LATEST_TAG = 'v2099.1.1';
const LATEST_RELEASE_PATH = '/github/repos/fm1randa/mdcli/releases/latest';

const ACCOUNTS_PATH = '/api/v1/cadastros/contas';
const CURRENCIES_PATH = '/api/v1/cadastros/contas/moedas';
const CATEGORIES_PATH = '/api/v1/cadastros/categorias';
const TAGS_PATH = '/api/v1/cadastros/tags';
const NEW_ACCOUNT_ID = 2001;

// Extra card without proximoVencimento so cards invoice (no --month) hits
// GET .../primeiraFatura (CREDIT_CARD_ACCOUNT alone always has a due date).
const CARD_NO_DUE: Account = {
  ...CREDIT_CARD_ACCOUNT,
  id: 203,
  nome: 'Cartão Teste Sem Vencimento',
  proximoVencimento: undefined,
  proximoFechamento: undefined,
};

// Card with a date-only due date (real use 2026-10-19): date-only
// proximoVencimento, which new Date() reads as UTC midnight (the 15th in
// Brazil), plus the card settings cards list --json reports.
const CARD_DATE_ONLY: Account = {
  ...CREDIT_CARD_ACCOUNT,
  id: 205,
  nome: 'Cartão Teste Dois',
  limite: 5000,
  fechamento: 11,
  contada: 201,
  proximoVencimento: '2026-11-16',
  proximoFechamento: '2026-11-05',
};

// The destination of an invoice payment is a card, which the other transfer categories refuse.
const CARD_PAYMENT_PERMISSIONS: Category['permissoes'] = {
  visivel: true,
  acoes: { editar: false, excluir: false },
  lancamento: {
    tipo: { c: 'in', v: ['t'] },
    contaOrigem: { tipo: { c: 'nin', v: ['CARTAOCREDITO'] }, tipoInvestimento: { c: 'nin', v: [2] } },
    contaDestino: { tipo: { c: 'in', v: ['CARTAOCREDITO'] } },
  },
};

// Real use (2026-10-16): an inactive category (hidden in the web app)
// listed after an active one with the same name. The two active "Casa" below
// reproduce #170: a name that matches several active categories is ambiguous.
const MOCK_CATEGORIES: CategoriesResponse = {
  ...CATEGORIES_RESPONSE,
  items: [
    ...CATEGORIES_RESPONSE.items,
    ...BUDGET_EXTRA_CATEGORIES,
    // The system category of an invoice payment, the web's tipoL 18 (mdb.js 45942).
    category(31, 'Pagamento de cartão', 't', { sistema: true, tipoL: 18, permissoes: CARD_PAYMENT_PERMISSIONS }),
    category(42, 'Moradia', 'd'),
    category(41, 'Moradia', 'd', { status: false }),
    category(43, 'Casa', 'd'),
    category(44, 'Casa', 'd'),
  ],
};

// Two active tags with the same name (any case): entries create --tags refuses
// the name as ambiguous, as the import does (#382). 502 Pessoal is inactive.
const MOCK_TAGS: TagsResponse = [
  ...TAGS_RESPONSE,
  { id: 504, nome: 'Mercado', status: true, cor: '00FF00' },
  { id: 505, nome: 'mercado', status: true, cor: '0000FF' },
];

const MOCK_ACCOUNTS: AccountsResponse = {
  ...ACCOUNTS_RESPONSE,
  items: [...ACCOUNTS_RESPONSE.items.map(withRecentStatement), CARD_NO_DUE, SAVINGS_ACCOUNT, CARD_DATE_ONLY, CLOSED_INVOICE_CARD, PIX_ACCOUNT, PAYMENT_CARD],
};

/** The accounts as the GET answers them. Linked on each read: MOCK_ACCOUNTS keeps PAYMENT_CARD itself, which the close mutates. */
function accountsResponse(): AccountsResponse {
  return { ...MOCK_ACCOUNTS, items: MOCK_ACCOUNTS.items.map((account) => withSavingsGoals(withConnection(account))) };
}

function accountType(tipoNovo: unknown) {
  return MOCK_ACCOUNTS.meta.tipos.find((t) => t.id === tipoNovo);
}

function accountOf(conta: unknown): Account | undefined {
  const id = idOf(conta);
  return MOCK_ACCOUNTS.items.find((a) => a.id === id);
}

function categoryOf(categoria: unknown): Category | undefined {
  const id = idOf(categoria);
  return MOCK_CATEGORIES.items.find((c) => c.id === id);
}

function accountTipo(conta: unknown): string | undefined {
  return accountOf(conta)?.tipo;
}

function isCreditCardId(conta: unknown): boolean {
  return accountTipo(conta) === 'CARTAOCREDITO';
}

async function accountsRoute(req: Request, path: string): Promise<Response> {
  if (path === ACCOUNTS_PATH) {
    if (req.method === 'GET') return json<'GET /v1/cadastros/contas'>(accountsResponse());
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      if (body instanceof Response) return body;
      const nome = body.nome;
      const type = accountType(body.tipoNovo);
      if (typeof nome !== 'string' || !nome) return badRequest('nome is required');
      if (!type) return badRequest(`unknown tipoNovo ${String(body.tipoNovo)}`);
      const tipo = type.nome;
      const created: Account = {
        id: NEW_ACCOUNT_ID,
        nome,
        tipo,
        tipoNovo: type.id,
        status: true,
        encerrada: false,
        exibirBP: body.exibirBP !== false,
        apenasTransferencia: false,
        saldoInicial: requiredNumber(body.saldoInicial ?? 0, 'saldoInicial'),
        moeda: requiredNumber(body.moeda ?? 1, 'moeda'),
        dataSaldoInicial: typeof body.dataSaldoInicial === 'string' ? body.dataSaldoInicial : undefined,
        considerarCarteiraInvestimentos: 1,
        liquidez: requiredNumber(body.liquidez ?? 1, 'liquidez'),
        permissoes: { visivel: true, acoes: { editar: true, excluir: true } },
        ...(typeof body.banco === 'string' && { banco: { id: body.banco, nome: body.banco, img: '', tipo: [tipo] } }),
      };
      return json<'POST /v1/cadastros/contas'>(created, 201);
    }
    return notFound();
  }

  const match = path.match(/^\/api\/v1\/cadastros\/contas\/(\d+)$/);
  const existing = match && accountOf(match[1]);
  if (!existing) return notFound();

  if (req.method === 'PUT') {
    const body = await readJsonBody(req);
    if (body instanceof Response) return body;
    const { banco: _banco, ...changes } = body;
    const updated: Account = { ...existing, ...changes, id: existing.id, tipo: accountType(changes.tipoNovo)?.nome ?? existing.tipo };
    return json<`PUT /v1/cadastros/contas/${number}`>(updated);
  }
  if (req.method === 'DELETE') {
    return new Response(null, { status: 204 });
  }
  return notFound();
}

/** The category with the PUT's name and parent; `nome` answers the "Parent/Child" path, as the GET does. */
async function updateCategoryRoute(req: Request, path: string): Promise<Response> {
  const existing = categoryOf(path.slice(CATEGORIES_PATH.length + 1));
  if (!existing) return notFound();
  const body = await readJsonBody(req);
  if (body instanceof Response) return body;
  if (typeof body.nome !== 'string' || !body.nome) return badRequest('nome is required');
  const parent = body.pai === 0 ? undefined : categoryOf(body.pai);
  if (body.pai !== 0 && !parent) return badRequest(`unknown pai ${String(body.pai)}`);
  const { pai: _pai, ...current } = existing;
  const updated: Category = {
    ...current,
    nome: parent ? `${parent.nome}/${body.nome}` : body.nome,
    nomeRel: body.nome,
    status: body.status !== false,
    ...(parent && { pai: parent.id }),
  };
  return json<`PUT /v1/cadastros/categorias/${number}`>(updated);
}

const server = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url);
    recordMockRequest(req.method, url.pathname, url.search);
    if (url.pathname === LATEST_RELEASE_PATH) return latestRelease(MOCK_LATEST_TAG);
    if (req.headers.get('Mdapikey') !== 'verify-key') {
      return unauthorized();
    }
    if (url.pathname === CURRENCIES_PATH && req.method === 'GET') {
      return json<'GET /v1/cadastros/contas/moedas'>(CURRENCIES_RESPONSE);
    }
    if (url.pathname === ACCOUNTS_PATH || url.pathname.startsWith(`${ACCOUNTS_PATH}/`)) {
      return accountsRoute(req, url.pathname);
    }
    if (url.pathname === CATEGORIES_PATH && req.method === 'GET') {
      return json<'GET /v1/cadastros/categorias'>(MOCK_CATEGORIES);
    }
    if (url.pathname.startsWith(`${CATEGORIES_PATH}/`) && req.method === 'PUT') {
      return updateCategoryRoute(req, url.pathname);
    }
    if (url.pathname === TAGS_PATH && req.method === 'GET') {
      return json<'GET /v1/cadastros/tags'>(MOCK_TAGS);
    }
    const validated = await validatePasswordRoute(req, url.pathname);
    if (validated) return validated;
    if (url.pathname.startsWith('/api/v1/cartoes/')) {
      const paid = await invoicePaymentRoute(req, url.pathname);
      if (paid) return paid;
      const card = cardsRoute(req, url.pathname, isCreditCardId, (id) => MOCK_ACCOUNTS.items.find((a) => a.id === id)?.limite);
      if (card) return card;
    }
    if (url.pathname === '/api/v2/lancamentos' && req.method === 'GET') {
      if (isCategoryEvolution(url)) return categoryEvolutionRoute(url, (id) => categoryOf(id)?.pai);
      return url.searchParams.get('type') === 'sum' ? balancesRoute(url, isCreditCardId) : entriesListRoute(url, accountTipo);
    }
    if (url.pathname === CASH_FLOW_PATH && req.method === 'GET') return cashFlowRoute(url, isCreditCardId);
    // duplicidade lives under /lancamentos, so it has to be claimed before that prefix.
    const imported = importRoute(req.method, url) ?? await importCommitRoute(req, url.pathname, accountTipo);
    if (imported) return imported;
    if (url.pathname === ENTRIES_PATH || url.pathname.startsWith(`${ENTRIES_PATH}/`)) {
      return entriesRoute(req, url.pathname, accountTipo);
    }
    if (url.pathname === '/api/v2/lancamentos/metasorcamento' || url.pathname === '/api/v1/metas/orcamento') {
      const budget = await budgetRoute(req.method, url, req);
      if (budget) return budget;
    }
    if (url.pathname === GOALS_PATH || url.pathname.startsWith(`${GOALS_PATH}/`)) {
      const goals = goalsRoute(req.method, url);
      if (goals) return goals;
    }
    const rule = await rulesRoute(req, url.pathname);
    if (rule) return rule;
    return connectionsRoute(req.method, url.pathname) ?? plasticsRoute(req.method, url.pathname) ?? sessionRoute(req.method, url) ?? notFound();
  },
});

// Line 1: port. Line 2: our own pid, so verify.sh can stop exactly this process
// even when `bun` is a wrapper script that does not exec.
console.log(`${server.port}\n${process.pid}`);
