import type { Entry } from '../../types/index.js';

/** Entry sign rules: the web app signs value fields from the entry type
 * (md.js, Tt; PR #138 followed the web bundle at
 * cdn.meudinheiroweb.com.br/js/md.js / mdb.js: valor = (tipo != 'r' ? -1 : 1) * |valor|).
 *
 * Transfers/payments keep the same convention: r is positive; everything else is
 * negative, except invoice payments (p) which keep their existing sign (0) when
 * edited because the web locks their type.
 */
export function signForType(tipo: 'd' | 'r' | 't'): 1 | -1;
export function signForType(tipo: string | undefined): 1 | -1 | 0;
export function signForType(tipo: string | undefined): 1 | -1 | 0 {
  if (tipo === 'r') return 1;
  if (tipo === 'd' || tipo === 't') return -1;
  if (tipo === 'p') return 0;
  return -1;
}

/**
 * The type the sign of a value gives an expense or income. Zero is income, as in the web's import and
 * savings forms (`valor < 0 ? "d" : "r"`, mdb.js 22057 and 47167).
 */
export function typeForSign(value: number): 'd' | 'r' {
  return value < 0 ? 'd' : 'r';
}

/** An entry that is neither a transfer nor an invoice payment. */
export interface OrdinaryEntry extends Entry {
  tipo?: 'd' | 'r';
}

export function isOrdinaryEntry(entry: Entry): entry is OrdinaryEntry {
  return !isTransferLike(entry.tipo);
}

/** A transfer (t) or an invoice payment (p): the web edits both as a transfer (mdb.js 46041). */
export function isTransferLike(tipo: string | undefined): tipo is 't' | 'p' {
  return tipo === 't' || tipo === 'p';
}
