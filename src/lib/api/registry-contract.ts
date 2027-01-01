import type { Account, AccountBank, AccountMeta, CardPlastic, Category, Currency, TagsResponse } from '../../types/index.js';
import type { Decoded } from '../unknown-value.js';
import { date, flag, listOf, nullable, number, object, oneOf, optional, text, type Contract } from './contract.js';

// Each registry record in two contracts (decodeRecords): the fields that find, filter or group by it,
// and the ones a command shows. A field in neither is not read, so its format does not matter here.

type AccountFound = Pick<Account, 'id' | 'nome' | 'tipo' | 'status' | 'encerrada' | 'moeda'>;
type AccountShown = Pick<Account,
  | 'tipoNovo' | 'banco' | 'limite' | 'liquidez' | 'saldoUltimoExtrato' | 'dataUltimoExtrato'
  | 'fechamento' | 'contada' | 'proximoVencimento' | 'proximoFechamento'>;
export type ReadAccount = AccountFound & Decoded<AccountShown>;

const BANK_CONTRACT: Contract<AccountBank> = { id: text, nome: text, img: text, tipo: listOf(text) };

export const ACCOUNT_FOUND: Contract<AccountFound> = { id: number, nome: text, tipo: text, status: flag, encerrada: flag, moeda: number };
export const ACCOUNT_SHOWN: Contract<AccountShown> = {
  tipoNovo: number,
  banco: optional(object(BANK_CONTRACT)),
  limite: optional(number),
  liquidez: optional(number),
  saldoUltimoExtrato: optional(number),
  dataUltimoExtrato: optional(date),
  fechamento: optional(number),
  contada: optional(number),
  // Any text here: card-invoice.ts, the one file that reads it, checks the date and owns what happens without one.
  proximoVencimento: optional(nullable(text)),
  proximoFechamento: optional(date),
};

/** The whole account, which an update sends back. */
export const ACCOUNT_CONTRACT: Contract<Account> = {
  ...ACCOUNT_FOUND,
  ...ACCOUNT_SHOWN,
  classificacaobp: optional(text),
  exibirBP: flag,
  apenasTransferencia: flag,
  saldoInicial: number,
  dataSaldoInicial: optional(date),
  considerarCarteiraInvestimentos: number,
  permissoes: object({
    visivel: flag,
    acoes: object({ editar: flag, excluir: flag }),
    lancamento: optional(nullable(object<Record<string, unknown>>({}))),
  }),
  criptoGcap: optional(number),
  connectionAccount: optional(number),
  connection: optional(number),
  tipoLimite: optional(number),
  finalidade: optional(number),
  temSenhaPdf: optional(object({ importacao: flag, notas: flag })),
  supportsFechamentoPosicao: optional(flag),
  metasEconomia: optional(listOf(number)),
};

type AccountType = AccountMeta['tipos'][number];
type AccountTypeFound = Pick<AccountType, 'id' | 'nome'>;
type AccountTypeShown = Omit<AccountType, keyof AccountTypeFound>;
export type ReadAccountType = AccountTypeFound & Decoded<AccountTypeShown>;

export const ACCOUNT_TYPE_FOUND: Contract<AccountTypeFound> = { id: number, nome: text };
export const ACCOUNT_TYPE_SHOWN: Contract<AccountTypeShown> = {
  liquidez: optional(number),
  basico: optional(flag),
  grupobp: optional(number),
  invest: optional(flag),
  pj: optional(flag),
  finalidades: optional(listOf(number)),
  sinalSaldoInicial: optional(nullable(number)),
};

type CategoryFound = Pick<Category, 'id' | 'nome' | 'tipo' | 'status' | 'pai'>;
type CategoryShown = Pick<Category, 'nomeRel' | 'sistema' | 'tipoL' | 'permissoes'>;
export type ReadCategory = CategoryFound & Decoded<CategoryShown>;

const IN_OR_NOT = oneOf('in', 'nin');
const ACCOUNT_CONDITION = optional(object({
  tipo: optional(object({ c: IN_OR_NOT, v: listOf(text) })),
  tipoInvestimento: optional(object({ c: IN_OR_NOT, v: listOf(number) })),
}));
const ENTRY_CONDITIONS: Contract<NonNullable<Category['permissoes']['lancamento']>> = {
  tipo: optional(object({ c: IN_OR_NOT, v: listOf(text) })),
  conta: ACCOUNT_CONDITION,
  contaOrigem: ACCOUNT_CONDITION,
  contaDestino: ACCOUNT_CONDITION,
};

export const CATEGORY_FOUND: Contract<CategoryFound> = { id: number, nome: text, tipo: oneOf('d', 'r', 't'), status: flag, pai: optional(number) };
export const CATEGORY_SHOWN: Contract<CategoryShown> = {
  nomeRel: text,
  sistema: flag,
  tipoL: optional(number),
  permissoes: object({
    visivel: flag,
    acoes: object({ editar: flag, excluir: flag }),
    lancamento: optional(nullable(object(ENTRY_CONDITIONS))),
  }),
};

/** The whole category, which an update sends back. */
export const CATEGORY_CONTRACT: Contract<Category> = { ...CATEGORY_FOUND, ...CATEGORY_SHOWN, _ordenacao: text };

type Tag = TagsResponse[number];
type TagFound = Pick<Tag, 'id' | 'nome' | 'status'>;
type TagShown = Pick<Tag, 'cor'>;
export type ReadTag = TagFound & Decoded<TagShown>;

export const TAG_FOUND: Contract<TagFound> = { id: number, nome: text, status: flag };
export const TAG_SHOWN: Contract<TagShown> = { cor: text };

type PlasticFound = Pick<CardPlastic, 'id' | 'nome'>;
type PlasticShown = Omit<CardPlastic, keyof PlasticFound>;
export type ReadPlastic = PlasticFound & Decoded<PlasticShown>;

export const PLASTIC_FOUND: Contract<PlasticFound> = { id: number, nome: text };
export const PLASTIC_SHOWN: Contract<PlasticShown> = {
  conta: number,
  tipo: text,
  status: optional(flag),
  permissoes: optional(object({ visivel: flag })),
};

type CurrencyFound = Pick<Currency, 'id'>;
type CurrencyShown = Pick<Currency, 'simbolo'>;
export type ReadCurrency = CurrencyFound & Decoded<CurrencyShown>;

export const CURRENCY_FOUND: Contract<CurrencyFound> = { id: number };
export const CURRENCY_SHOWN: Contract<CurrencyShown> = { simbolo: text };
