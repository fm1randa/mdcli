import type { EntriesParams, EntriesResponse, CreateEntryPayload, CreateEntryResponse, UpdateEntryPayload, UpdateTransferPayload, Entry } from '../../types/index.js';
import { setEntriesPreferences } from '../entries-preferences.js';
import { t } from '../i18n/index.js';
import type { Decoded } from '../unknown-value.js';
import { anything, decodeRecords, decodeToShow, decodeOrFail, nullable, number, object, optional, type Contract } from './contract.js';
import { ENTRY_CONTRACT, SERIES_LINK_CONTRACT, STATEMENT_COUNTED, STATEMENT_SHOWN, type ReadEntry, type SeriesLink } from './entry-contract.js';
import { request } from './request.js';
import { loadSessionPreferences } from './session.js';

/** GET /v1/lancamentos/:id as the API sent it, unchecked (`entries show --raw`). */
export async function fetchRawEntry(id: number): Promise<unknown> {
  return request('GET', `/v1/lancamentos/${id}`);
}

const entryContext = (id: number): string => `GET /v1/lancamentos/${id}`;

/** An entry to show: a field in an unexpected format is unknown. */
export async function fetchEntry(id: number): Promise<Decoded<Entry>> {
  return decodeToShow(ENTRY_CONTRACT, await fetchRawEntry(id), entryContext(id));
}

/** An entry to save again. The update echoes it, so every field has to be in the expected format. */
export async function fetchEntryToUpdate(id: number): Promise<Entry> {
  return decodeOrFail(ENTRY_CONTRACT, await fetchRawEntry(id), entryContext(id));
}

/** An entry to delete: only the fields that decide the scope of the delete stop it; the others are shown. */
export async function fetchEntryToDelete(id: number): Promise<Decoded<Entry> & SeriesLink> {
  const body = await fetchRawEntry(id);
  const link = decodeOrFail(SERIES_LINK_CONTRACT, body, entryContext(id));
  return { ...decodeToShow(ENTRY_CONTRACT, body, entryContext(id)), agendaId: link.agendaId, parcela: link.parcela };
}

const ENTRIES_PAGE_SIZE = 200;
const MAX_ENTRIES_PAGES = 100;

/** Fetches every page of entries matching the filters. */
export async function fetchAllEntries(params: Omit<EntriesParams, 'page' | 'pageSize'>): Promise<ReadEntry[]> {
  const entries: ReadEntry[] = [];
  for (let page = 1; page <= MAX_ENTRIES_PAGES; page++) {
    const response = await fetchEntries({ ...params, page, pageSize: ENTRIES_PAGE_SIZE });
    entries.push(...response.list);
    if (response.list.length === 0) {
      return entries;
    }
    if (response.total !== undefined) {
      // The server may cap pageSize below what was requested, so a short page
      // alone does not mean the last page — only total does.
      if (entries.length >= response.total) {
        return entries;
      }
    } else if (response.list.length < ENTRIES_PAGE_SIZE) {
      return entries;
    }
  }
  throw new Error(t('errorTooManyEntries', MAX_ENTRIES_PAGES * ENTRIES_PAGE_SIZE));
}

interface EntriesBody {
  list: unknown;
  meta?: Pick<NonNullable<EntriesResponse['meta']>, 'total'> | null;
}
const ENTRIES_CONTRACT: Contract<EntriesBody> = { list: anything, meta: optional(nullable(object({ total: optional(number) }))) };
const ENTRIES_CONTEXT = 'GET /v2/lancamentos';

/** One page, and how many entries match; without a total, a page shorter than the requested size is the last one. */
async function fetchEntries(params: EntriesParams): Promise<{ list: ReadEntry[]; total: number | undefined }> {
  const contas = JSON.stringify({ faturas: params.includeFaturas ?? true, ids: params.accountIds });

  const list = JSON.stringify({
    sumPrevPages: true,
    orderBy: [{ t: 'data' }, { t: 'datac' }, { t: 'valor' }],
    page: params.page ?? 1,
    pageSize: params.pageSize ?? 200,
  });

  const queryParams = new URLSearchParams({
    contas,
    fim: params.endDate,
    finalidade: '1',
    inicio: params.startDate,
    list,
    ordenarMesmaData: '4',
    status: (params.status ?? 15).toString(),
    tipoLancamento: (params.entryType ?? 15).toString(),
    type: 'list',
  });
  setEntriesPreferences(queryParams, await loadSessionPreferences());

  if (params.categoryIds?.length) {
    queryParams.set('categorias', JSON.stringify({ ids: params.categoryIds.map(String) }));
  }

  if (params.tagIds?.length) {
    queryParams.set('tags', JSON.stringify({ ids: params.tagIds.map(String) }));
  }

  // Like the web app, only sent when the filter is on (absent = every kind).
  if (params.repetition !== undefined) {
    queryParams.set('tipoRepeticao', params.repetition.toString());
  }

  if (params.regime) queryParams.set('regime', params.regime);

  if (params.keywords) {
    queryParams.set('palavras', params.keywords);
  }

  if (params.value !== undefined) {
    queryParams.set('valor', params.value.toString());
  }

  const body = decodeOrFail(ENTRIES_CONTRACT, await request('GET', `/v2/lancamentos?${queryParams.toString()}`), ENTRIES_CONTEXT);
  return { list: decodeRecords(STATEMENT_COUNTED, STATEMENT_SHOWN, body.list, ENTRIES_CONTEXT), total: body.meta?.total };
}

export async function createEntry(payload: CreateEntryPayload): Promise<CreateEntryResponse> {
  return request<CreateEntryResponse>('POST', '/v1/lancamentos', payload);
}

export async function updateEntry(id: number, payload: UpdateEntryPayload | UpdateTransferPayload): Promise<CreateEntryResponse> {
  return request<CreateEntryResponse>('PUT', `/v1/lancamentos/${id}`, payload);
}

/**
 * `todos` is the web app's delete scope, sent as a query parameter exactly
 * like its lancamentosService.delete does ($http.delete(url, { params: { todos } })):
 * true = this and the following occurrences of the series, false = only this one.
 */
export async function deleteEntry(id: number, todos?: boolean): Promise<void> {
  const query = todos === undefined ? '' : `?todos=${todos}`;
  return request<void>('DELETE', `/v1/lancamentos/${id}${query}`);
}
