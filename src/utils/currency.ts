import chalk from 'chalk';
import type { MoneyText } from '../types/index.js';

// The only place that formats money: an ESLint rule bans
// toLocaleString(..., { style: 'currency' }) elsewhere (Maintenance 2026-10-19).
function brl(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** The symbol of BRL, the currency the format below is written in. */
export const BRL_SYMBOL = 'R$';

/** The symbol of a currency the list lacks: the web's `moeda` filter prints it as '', so the number shows alone. */
export const UNLISTED_SYMBOL = '';

/**
 * The BRL format with `symbol` in place of R$, so BRL keeps its format and another currency shows
 * its own symbol, as the web's `currency` filter with `moeda` does. `UNLISTED_SYMBOL` leaves the
 * number alone.
 */
function inCurrency(value: number, symbol: string): string {
  const text = brl(value);
  if (symbol === BRL_SYMBOL) return text;
  return text.replace(/R\$\s/u, () => (symbol === UNLISTED_SYMBOL ? '' : `${symbol}\u00a0`));
}

function colored(value: number, text: string): MoneyText {
  // eslint-disable-next-line local/no-type-assertion -- the brand constructor: only this module formats money, and both exported formatters end here.
  return (value >= 0 ? chalk.green(text) : chalk.red(text)) as MoneyText;
}

/** The currency `symbol` with its sign (-R$ 12,50), green when >= 0 and red otherwise. */
export function formatCurrency(value: number, symbol: string): MoneyText {
  return colored(value, inCurrency(value, symbol));
}

/**
 * The currency `symbol` without the sign, colored by it. Only where the magnitude is the point:
 * the Income and Expenses columns of entries summary.
 */
export function formatMagnitude(value: number, symbol: string): MoneyText {
  return colored(value, inCurrency(Math.abs(value), symbol));
}

/**
 * Whole cents of the value's magnitude, the unit to compare or split money
 * in: 0.1 + 0.2 is 30 cents, not 0.30000000000000004 (Maintenance 2026-10-21).
 */
export function toCents(value: number): number {
  return Math.round(Math.abs(value) * 100);
}

/**
 * The signed value rounded to cents, for totals: 0.1 + 0.2 is 0.3. A rest such as -2.7e-17 is 0, not
 * the -0 that prints as "-R$ 0,00".
 */
export function roundToCents(value: number): number {
  return Math.round(value * 100) / 100 + 0;
}
