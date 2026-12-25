// Checked by `bun run typecheck`, never run: each @ts-expect-error fails tsc as "unused" the day a
// contract stops being tied to the response type (#497). The first one is the control.
import { flag, number, optional, text, type Contract } from '../src/lib/api/contract.js';
import type { Entry } from '../src/types/index.js';

type Halves = Pick<Entry, 'valor' | 'transferencia'>;

export const TIED: Contract<Halves> = { valor: number, transferencia: optional(number) };
// @ts-expect-error #270: transferencia is a number, so a contract that accepts a boolean is refused.
export const WRONG_TYPE: Contract<Halves> = { valor: number, transferencia: optional(flag) };
// @ts-expect-error a field of the type with no check, optional ones included.
export const MISSING_FIELD: Contract<Halves> = { valor: number };
// @ts-expect-error a check for a field the type lacks.
export const EXTRA_FIELD: Contract<Halves> = { valor: number, transferencia: optional(number), nota: text };
