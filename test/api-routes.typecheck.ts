// Checked by `bun run typecheck`, never run: each @ts-expect-error fails tsc
// as "unused" the day the route types stop refusing that payload, and the line
// after it is the positive control that the same call compiles in shape.
import { json } from '../scripts/mock-http.js';
import type { Rule } from '../src/types/index.js';
import { ACCOUNTS_RESPONSE, CHECKING_ACCOUNT, SAMPLE_ENTRIES, category, firstInvoice } from './fixtures.js';
import type { MockApi } from './helpers.js';

const CATEGORY = category(30, 'Transferência', 't');
const RULE: Rule = { id: 71, nome: 'mercado teste', descricao: 'Mercado', tipoLancamento: 'd', status: true, descricaoImportacao: true, categoria: 11, conta: 201, tags: [] };

export function refusesTestFixtures(api: MockApi): void {
  // @ts-expect-error #266: primeiraFatura answers an object, not a date string.
  api.on('GET /v1/cartoes/202/primeiraFatura', () => '2026-02-21T00:00:00');
  api.on('GET /v1/cartoes/202/primeiraFatura', () => firstInvoice(202, '2026-02-21T00:00:00', '2026-02-11T00:00:00'));

  // @ts-expect-error #270: GET /v1/lancamentos/:id answers transferencia as a number.
  api.on('GET /v1/lancamentos/70', { ...SAMPLE_ENTRIES[0], transferencia: true });
  api.on('GET /v1/lancamentos/70', { ...SAMPLE_ENTRIES[0], transferencia: 0 });

  // @ts-expect-error a route the map does not know has no response type.
  api.on('GET /v1/rota/inexistente', {});
}

export function refusesMockPayloads(): Response[] {
  return [
    // @ts-expect-error the accounts list carries meta beside items.
    json<'GET /v1/cadastros/contas'>({ items: [CHECKING_ACCOUNT] }),
    json<'GET /v1/cadastros/contas'>({ meta: { tipos: [], gruposbp: [], finalidades: [] }, items: [CHECKING_ACCOUNT] }),
    // @ts-expect-error #338: the statement row's _ca.t is a list of keyword objects, not strings.
    json<'GET /v1/integracao/account/301/transactions'>({ lancamentos: [{ _ca: { t: ['mercado'] } }] }),
    json<'GET /v1/integracao/account/301/transactions'>({ lancamentos: [{ _ca: { t: [{ k: { k: 'mercado', v: 'mercado' }, d: [] }] } }] }),
    // @ts-expect-error #466: descricaoImportacao is a boolean, not the text the rule fills in.
    json<'GET /v1/regras'>([{ ...RULE, descricaoImportacao: 'Mercado' }]),
    json<'GET /v1/regras'>([RULE]),
    // @ts-expect-error #466: an in/nin condition of permissoes.lancamento, not a bare list of account types.
    json<'GET /v1/cadastros/categorias'>({ meta: { dfc: [], dre: [] }, items: [{ ...CATEGORY, permissoes: { ...CATEGORY.permissoes, lancamento: { contaDestino: { tipo: ['POUPANCA'] } } } }] }),
    json<'GET /v1/cadastros/categorias'>({ meta: { dfc: [], dre: [] }, items: [CATEGORY] }),
    // @ts-expect-error #466: the account carries the Connection's ID, not the Connection.
    json<'GET /v1/cadastros/contas'>({ ...ACCOUNTS_RESPONSE, items: [{ ...CHECKING_ACCOUNT, connection: { id: 501 } }] }),
    json<'GET /v1/cadastros/contas'>({ ...ACCOUNTS_RESPONSE, items: [{ ...CHECKING_ACCOUNT, connection: 501, connectionAccount: 301 }] }),
    // @ts-expect-error #466: creationInfo is an object the web reads field by field.
    json<'GET /v1/integracao/connections'>([{ id: 501, accounts: [{ id: 301, creationInfo: 'Conta Teste' }] }]),
    json<'GET /v1/integracao/connections'>([{ id: 501, accounts: [{ id: 301, creationInfo: { accountName: 'Conta Teste' } }] }]),
    // @ts-expect-error #522: temSenhaPdf is an object, one flag per kind of PDF.
    json<'GET /v1/cadastros/contas'>({ ...ACCOUNTS_RESPONSE, items: [{ ...CHECKING_ACCOUNT, temSenhaPdf: false }] }),
    json<'GET /v1/cadastros/contas'>({ ...ACCOUNTS_RESPONSE, items: [{ ...CHECKING_ACCOUNT, temSenhaPdf: { importacao: true, notas: false } }] }),
    // #522: null on some account types.
    json<'GET /v1/cadastros/contas'>({ meta: { ...ACCOUNTS_RESPONSE.meta, tipos: [{ id: 122, nome: 'Poupança', sinalSaldoInicial: null }] }, items: [] }),
    // @ts-expect-error #522: the connector carries the bank, not its ID.
    json<'GET /v1/integracao/connections'>([{ id: 501, connector: { banco: 'teste' } }]),
    json<'GET /v1/integracao/connections'>([{ id: 501, connector: { banco: { id: 'teste', nome: 'Banco Teste', img: '', tipo: [] }, status: null, stable: null, credentials: [{ name: 'usuario', type: 'text' }] } }]),
    // #522: null on part of the invoices.
    json<'GET /v1/cartoes/202/fatura/2026-01-16'>({ vencimento: '2026-01-16', fechamento: '2026-01-08', valor: 0, resumo: { disponivel: null, valorFaturaAnterior: null } }),
    // @ts-expect-error #522: the keywords of a suggested field are a list of keyword objects.
    json<'GET /v1/integracao/account/301/transactions'>({ lancamentos: [{ _ca: { c: { r: { categoria: { v: '20', k: ['padaria'] } } } } }] }),
    json<'GET /v1/integracao/account/301/transactions'>({ lancamentos: [{ _ca: { c: { r: { categoria: { v: '20', k: [{ k: 'padaria' }] }, conta: { v: 201 }, descricao: { v: 'Padaria' } } } } }] }),
    // @ts-expect-error json without a route accepts no body.
    json(CHECKING_ACCOUNT),
  ];
}
