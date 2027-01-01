import type { Category, CreateCategoryPayload, UpdateCategoryPayload, Account, CreateAccountPayload, UpdateAccountPayload, CreateTagPayload, CreateTagResponse, WithNulls } from '../../types/index.js';
import { t } from '../i18n/index.js';
import { asRecord } from '../payload.js';
import { decodeRecords, decodeRecordToUpdate } from './contract.js';
import {
  ACCOUNT_CONTRACT, ACCOUNT_FOUND, ACCOUNT_SHOWN, ACCOUNT_TYPE_FOUND, ACCOUNT_TYPE_SHOWN, CATEGORY_CONTRACT, CATEGORY_FOUND, CATEGORY_SHOWN,
  CURRENCY_FOUND, CURRENCY_SHOWN, PLASTIC_FOUND, PLASTIC_SHOWN, TAG_FOUND, TAG_SHOWN,
  type ReadAccount, type ReadAccountType, type ReadCategory, type ReadCurrency, type ReadPlastic, type ReadTag,
} from './registry-contract.js';
import { request } from './request.js';

// Cadastros: categories, accounts, tags and card plastics.

export const ACCOUNTS_CONTEXT = 'GET /v1/cadastros/contas';
const CATEGORIES_CONTEXT = 'GET /v1/cadastros/categorias';

/** The registry of an answer that also carries `meta`. */
function registryBody(body: unknown, context: string): Record<string, unknown> {
  const record = asRecord(body);
  if (record === null) throw new Error(t('errorApiUnexpectedBody', context));
  return record;
}

const fetchAccountBody = async (): Promise<Record<string, unknown>> =>
  registryBody(await request('GET', '/v1/cadastros/contas?meta=true&paginate=false'), ACCOUNTS_CONTEXT);

const fetchCategoryBody = async (): Promise<Record<string, unknown>> =>
  registryBody(await request('GET', '/v1/cadastros/categorias?meta=true&paginate=false'), CATEGORIES_CONTEXT);

const readCategories = ({ items }: Record<string, unknown>): ReadCategory[] =>
  decodeRecords(CATEGORY_FOUND, CATEGORY_SHOWN, items, CATEGORIES_CONTEXT);

export async function fetchCategories(): Promise<{ items: ReadCategory[] }> {
  return { items: readCategories(await fetchCategoryBody()) };
}

/** The category with `id`, whole, to send back, and the catalog a new parent is picked from. */
export async function fetchCategoryToUpdate(id: number): Promise<{ items: ReadCategory[]; existing: WithNulls<Category> | undefined }> {
  const body = await fetchCategoryBody();
  return { existing: decodeRecordToUpdate(CATEGORY_CONTRACT, body.items, id, CATEGORIES_CONTEXT), items: readCategories(body) };
}

export async function createCategory(payload: CreateCategoryPayload): Promise<Category> {
  return request<Category>('POST', '/v1/cadastros/categorias', payload);
}

export async function updateCategory(id: number, payload: UpdateCategoryPayload): Promise<Category> {
  return request<Category>('PUT', `/v1/cadastros/categorias/${id}`, payload);
}

export async function deleteCategory(id: number, moveEntriesToId: number): Promise<void> {
  return request<void>('DELETE', `/v1/cadastros/categorias/${id}?idDestino=${moveEntriesToId}`);
}

export async function fetchAccounts(): Promise<{ items: ReadAccount[] }> {
  return { items: decodeRecords(ACCOUNT_FOUND, ACCOUNT_SHOWN, (await fetchAccountBody()).items, ACCOUNTS_CONTEXT) };
}

const readAccountTypes = ({ meta }: Record<string, unknown>): ReadAccountType[] =>
  decodeRecords(ACCOUNT_TYPE_FOUND, ACCOUNT_TYPE_SHOWN, asRecord(meta)?.tipos, `${ACCOUNTS_CONTEXT} meta.tipos`);

/** The account types, which the API sends with the accounts. */
export async function fetchAccountTypes(): Promise<ReadAccountType[]> {
  return readAccountTypes(await fetchAccountBody());
}

/** The account with `id`, whole, to send back, and the types it may change to. */
export async function fetchAccountToUpdate(id: number): Promise<{ existing: WithNulls<Account> | undefined; types: ReadAccountType[] }> {
  const body = await fetchAccountBody();
  return { existing: decodeRecordToUpdate(ACCOUNT_CONTRACT, body.items, id, ACCOUNTS_CONTEXT), types: readAccountTypes(body) };
}

export async function createAccount(payload: CreateAccountPayload): Promise<Account> {
  return request<Account>('POST', '/v1/cadastros/contas', payload);
}

export async function updateAccount(id: number, payload: UpdateAccountPayload): Promise<Account> {
  return request<Account>('PUT', `/v1/cadastros/contas/${id}`, payload);
}

export async function deleteAccount(id: number): Promise<void> {
  return request<void>('DELETE', `/v1/cadastros/contas/${id}`);
}

/** The currencies an account can use; the web loads them once (moedaService.carregarDisponiveis). */
export async function fetchCurrencies(): Promise<ReadCurrency[]> {
  return decodeRecords(CURRENCY_FOUND, CURRENCY_SHOWN, await request('GET', '/v1/cadastros/contas/moedas'), 'GET /v1/cadastros/contas/moedas');
}

export function isCreditCard(account: Pick<Account, 'tipo'>): boolean {
  return account.tipo === 'CARTAOCREDITO';
}

export async function fetchTags(): Promise<ReadTag[]> {
  return decodeRecords(TAG_FOUND, TAG_SHOWN, await request('GET', '/v1/cadastros/tags?paginate=false'), 'GET /v1/cadastros/tags');
}

export async function createTag(payload: CreateTagPayload): Promise<CreateTagResponse> {
  return request<CreateTagResponse>('POST', '/v1/cadastros/tags', payload);
}

export async function updateTag(id: number, payload: CreateTagPayload): Promise<CreateTagResponse> {
  return request<CreateTagResponse>('PUT', `/v1/cadastros/tags/${id}`, payload);
}

export async function deleteTag(id: number): Promise<void> {
  return request<void>('DELETE', `/v1/cadastros/tags/${id}`);
}

/** Every plastic of every card (the web app loads them with paginate=false). */
export async function fetchPlastics(): Promise<ReadPlastic[]> {
  return decodeRecords(PLASTIC_FOUND, PLASTIC_SHOWN, await request('GET', '/v1/cadastros/plasticos?paginate=false'), 'GET /v1/cadastros/plasticos');
}
