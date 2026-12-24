/**
 * The type of an entry the API sends without one: an expense. The web signs its value the same way
 * (`tipo != "r" ? -1 : 1`, mdb.js 46335). A card invoice item is the exception: its type comes from
 * the sign (card-entries.ts).
 */
export function typeOrExpense<T extends string>(tipo: T | undefined): T | 'd' {
  return tipo ?? 'd';
}
