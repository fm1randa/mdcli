declare const moneyText: unique symbol;

/**
 * Money as formatCurrency and formatMagnitude in src/utils/currency.ts write it: with the account's
 * currency symbol, the sign and its color. A catalog message that shows money takes this type, so a
 * string formatted elsewhere, by toLocaleString, Intl.NumberFormat or toFixed, does not compile there (#492).
 */
export type MoneyText = string & { readonly [moneyText]: true };
