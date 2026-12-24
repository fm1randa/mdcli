// Checked by `bun run typecheck`, never run: each @ts-expect-error fails tsc as "unused" the day a
// loose parser gives a number again (src/types/loose-number.d.ts, #492). The last lines are the
// positive control.
import { parseAmount, parseId, parseInteger } from '../src/utils/parse.js';

declare const text: string;
const { parseInt: destructured } = Number;
const Alias = Number;

export function refusesLooseNumbers(): number[] {
  return [
    // @ts-expect-error '' is 0 and '1e3' is 1000.
    Number(text),
    // @ts-expect-error '12abc' is 12.
    Number.parseInt(text, 10),
    // @ts-expect-error the same loose parse under another spelling.
    parseInt(text, 10),
    // @ts-expect-error '1.5abc' is 1.5.
    Number.parseFloat(text),
    // @ts-expect-error the same loose parse under another spelling.
    parseFloat(text),
    // @ts-expect-error the same loose parse under another spelling.
    new Number(text),
    // @ts-expect-error the same loose parse under another spelling.
    Number.call(null, text),
    // @ts-expect-error the same loose parse under another spelling.
    parseInt.call(null, text, 10),
    // @ts-expect-error the same loose parse under another spelling.
    parseFloat.bind(null)(text),
    // @ts-expect-error the same loose parse under another spelling.
    Number.parseInt.apply(null, [text, 10]),
    // @ts-expect-error the same loose parse under another spelling.
    Reflect.apply(Number, null, [text]),
    // @ts-expect-error a global read, which the lint rule this type replaced did not see.
    globalThis.Number(text),
    // @ts-expect-error the same loose parse under another spelling.
    globalThis.parseInt(text, 10),
    // @ts-expect-error a computed member.
    Number['parseInt'](text, 10),
    // @ts-expect-error the same loose parse under another spelling.
    destructured(text, 10),
    // @ts-expect-error the same loose parse under another spelling.
    Alias(text),
  ];
}

// src/commands/entries/card-entries.ts at df07619^: the code the lint rule came from (#130).
export function refusesTheOriginalCopy(entries: { id: number | string }[]): number[] {
  // @ts-expect-error the parsed ID is not a number.
  return entries.map((e) => (typeof e.id === 'number' ? e.id : Number.parseInt(e.id, 10)));
}

export function refusesLooseMappers(): number[][] {
  return [
    // @ts-expect-error each item is parsed loosely.
    [text].map(Number),
    // @ts-expect-error each item is parsed loosely.
    [text].map(parseInt),
    // @ts-expect-error each item is parsed loosely.
    [text].map(parseFloat),
    // @ts-expect-error each item is parsed loosely.
    [text].map(Number.parseInt),
  ];
}

export function refusesLooseOperands(): unknown[] {
  return [
    // @ts-expect-error unary + would turn the result back into a number.
    +Number(text),
    // @ts-expect-error tsc refuses a symbol as an operand.
    Number(text) * 1,
    // @ts-expect-error tsc refuses a symbol as an operand.
    Number(text) > 0,
    // @ts-expect-error tsc refuses a symbol as an operand.
    `${Number(text)}`,
  ];
}

export function acceptsStrictNumbers(): (number | undefined)[] {
  return [parseId(text), parseInteger(text), parseAmount(text)];
}

export function acceptsNumberMembers(value: number): boolean {
  return Number.isSafeInteger(value) && value <= Number.MAX_SAFE_INTEGER;
}
