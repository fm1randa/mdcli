import { isCalendarDate } from '../../../lib/dates.js';
import { asRecord, idOrNull, numberOrNull } from '../../../lib/payload.js';

/** The row's tipo: `d` expense, `r` income, `t` transfer. The AI token is keyed by it. */
type SuggestionKind = 'd' | 'r' | 't';
/** The `_ca.c` bucket: a transfer is `te` (incoming) or `ts` (outgoing), like the web's `ja` map. */
type SuggestionBucket = 'd' | 'r' | 'te' | 'ts';

/** `d` for a negative value, `r` for a positive one, `t` when `_ca.st` is a transfer. Zero is neither. */
function suggestionKind(value: number | null, transfer: boolean): SuggestionKind | null {
  if (transfer) return 't';
  if (value !== null && value < 0) return 'd';
  if (value !== null && value > 0) return 'r';
  return null;
}

/** The web reads a transfer's fields from `ts` when the value is negative and from `te` otherwise (mdb.js 11810). */
function bucketOf(kind: SuggestionKind | null, value: number | null): SuggestionBucket | null {
  if (kind !== 't') return kind;
  return value !== null && value < 0 ? 'ts' : 'te';
}

function fieldValue(ca: Record<string, unknown> | null, bucket: SuggestionBucket | null, field: string): unknown {
  if (ca === null || bucket === null) return undefined;
  const groups = asRecord(ca.c);
  const fields = asRecord(groups?.[bucket]);
  const entry = asRecord(fields?.[field]);
  return entry?.v;
}

/** The row's `_ca`, its tipo, and the bucket its suggestion is read from. */
function readCa(row: unknown): { ca: Record<string, unknown> | null; kind: SuggestionKind | null; bucket: SuggestionBucket | null } {
  const record = asRecord(row);
  const ca = asRecord(record?._ca);
  const value = numberOrNull(record?.valor);
  const kind = suggestionKind(value, ca?.st === true);
  return { ca, kind, bucket: bucketOf(kind, value) };
}

interface LearnedFields {
  categoryId: number | null;
  suggestedDescription: string | null;
  suggestedTagIds: number[];
  /** The rule's other Account (`contaT`), only on a transfer. */
  transferAccountId: number | null;
}

/** Category, description, tag ids and transfer Account from `_ca.c[bucket]`, with `_ca.d` as the description fallback. */
export function learnedFields(row: unknown): LearnedFields {
  const { ca, kind, bucket } = readCa(row);
  const fromField = fieldValue(ca, bucket, 'descricao');
  let suggestedDescription: string | null = null;
  if (typeof fromField === 'string') suggestedDescription = fromField;
  else if (ca !== null && typeof ca.d === 'string') suggestedDescription = ca.d;
  return {
    categoryId: idOrNull(fieldValue(ca, bucket, 'categoria')),
    suggestedDescription,
    suggestedTagIds: bucket === null ? [] : tagIds(fieldValue(ca, bucket, 'tags')),
    transferAccountId: kind === 't' ? idOrNull(fieldValue(ca, bucket, 'contaT')) : null,
  };
}

export interface AiRequest {
  kind: SuggestionKind;
  token: unknown;
}

/** `_ca.ait[tipo]`, the token the web app sends to the AI, with the row's tipo. Null when there is none. */
export function aiRequest(row: unknown): AiRequest | null {
  const { ca, kind } = readCa(row);
  if (ca === null || kind === null) return null;
  const token = asRecord(ca.ait)?.[kind] ?? null;
  return token === null ? null : { kind, token };
}

/** Smallest and largest calendar dates on the loaded rows. No date means no duplicate lookup. */
export function loadedDateBounds(dates: readonly (string | null)[]): { start: string; end: string } | null {
  let start: string | null = null;
  let end: string | null = null;
  for (const date of dates) {
    if (date === null || !isCalendarDate(date)) continue;
    if (start === null || date < start) start = date;
    if (end === null || date > end) end = date;
  }
  if (start === null || end === null) return null;
  return { start, end };
}

/** Id of the first entry with this date and value, or null when nothing pairs. */
export function duplicateId(date: string | null, value: number | null, payload: unknown): number | null {
  if (date === null || value === null) return null;
  const record = asRecord(payload);
  const rows = record?.[date];
  if (!Array.isArray(rows)) return null;
  for (const row of rows) {
    const item = asRecord(row);
    if (numberOrNull(item?.valor) !== value) continue;
    const id = idOrNull(item?.id);
    if (id !== null) return id;
  }
  return null;
}

function tagIds(value: unknown): number[] {
  if (Array.isArray(value)) {
    const ids: number[] = [];
    for (const item of value) {
      const id = idOrNull(item);
      if (id !== null) ids.push(id);
    }
    return ids;
  }
  const id = idOrNull(value);
  return id === null ? [] : [id];
}

