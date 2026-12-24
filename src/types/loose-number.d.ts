/**
 * What the loose string parsers return in this repository: a value nothing takes as a number.
 * Number('') is 0, Number('1e3') is 1000 and parseInt('12abc') is 12, so a string becomes a number
 * only through parseId, parseInteger or parseAmount in src/utils/parse.ts. These overloads come before
 * the ones of lib.es5.d.ts, so tsc refuses the result under any spelling: an alias, a computed member,
 * globalThis, .call or .map(Number). It is a symbol because tsc also refuses a symbol in arithmetic,
 * in a comparison, in a template literal and under unary +.
 */
declare const useTheHelpersInSrcUtilsParse: unique symbol;
type LooseNumber = typeof useTheHelpersInSrcUtilsParse;

interface NumberConstructor {
  new (value?: unknown): LooseNumber;
  (value?: unknown): LooseNumber;
  parseInt(text: string, radix?: number): LooseNumber;
  parseFloat(text: string): LooseNumber;
}

declare function parseInt(text: string, radix?: number): LooseNumber;
declare function parseFloat(text: string): LooseNumber;
