// Checked by `bun run typecheck`, never run: each @ts-expect-error fails tsc as "unused" the day a
// contract stops being tied to the response type (#497). The first one is the control.
import { decodeOrFail, flag, number, optional, text, type Contract } from '../src/lib/api/contract.js';
import type { Entry, EntryId } from '../src/types/index.js';

type Halves = Pick<Entry, 'valor' | 'transferencia'>;

export const TIED: Contract<Halves> = { valor: number, transferencia: optional(number) };
// @ts-expect-error #270: transferencia is a number, so a contract that accepts a boolean is refused.
export const WRONG_TYPE: Contract<Halves> = { valor: number, transferencia: optional(flag) };
// @ts-expect-error a field of the type with no check, optional ones included.
export const MISSING_FIELD: Contract<Halves> = { valor: number };
// @ts-expect-error a check for a field the type lacks.
export const EXTRA_FIELD: Contract<Halves> = { valor: number, transferencia: optional(number), nota: text };

// JAR-053: a check that finds nothing gives any value its type, a brand included, with no cast. Only
// src/lib/api/contract.ts builds one, so an object with the same shape is refused, copied members included.
type Marked = { id: EntryId };
// @ts-expect-error a handwritten check.
export const FORGED: Marked = decodeOrFail<Marked>({ id: { mismatches: () => [] } }, { id: 'x' }, 'GET /x');
// @ts-expect-error a real check spread into a handwritten one.
export const SPREAD: Contract<Halves> = { valor: { ...number, mismatches: () => [] }, transferencia: optional(number) };
// @ts-expect-error a check of plain text does not give the mark.
export const UNMARKED: Contract<Marked> = { id: text };
