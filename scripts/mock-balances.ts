// GET /v2/lancamentos type=sum for scripts/mock-api.ts (the web's account balances, #67), and the movements it adds up.
import type { AccountBalancesResponse, AccountBalanceSum } from '../src/types/index.js';
import { roundToCents } from '../src/utils/currency.js';
import { SEEDED_ENTRIES } from './mock-entry-seed.js';
import { json, requestedAccountIds } from './mock-http.js';

/** What an entry moves on one account. */
export interface Movement {
  conta: number;
  tipo: 'd' | 'r' | 'ts' | 'te';
  valor: number;
  date: string;
  status: string;
}

export const total = (items: ReadonlyArray<{ valor: number }>): number => roundToCents(items.reduce((sum, e) => sum + e.valor, 0));

const transferType = (valor: number): 'ts' | 'te' => (valor < 0 ? 'ts' : 'te');

/** Each seeded entry on its account; a transfer moves both of its accounts (#532). */
export function seededMovements(): Movement[] {
  return Object.values(SEEDED_ENTRIES).flatMap((entry): Movement[] => {
    const { conta, contaT, valor, valorT, tipo, dataPrevista: date, status } = entry;
    if (tipo === 'd' || tipo === 'r') return [{ conta, tipo, valor, date, status }];
    const origin: Movement = { conta, tipo: transferType(valor), valor, date, status };
    return contaT === undefined || valorT === undefined
      ? [origin]
      : [origin, { conta: contaT, tipo: transferType(valorT), valor: valorT, date, status }];
  });
}

const CONFIRMED_LABELS = ['conciliado', 'confirmado'];

/**
 * GET /v2/lancamentos type=sum grouped by account (the web's balances): every
 * seeded entry up to fim is projetado, the confirmed ones also confirmado.
 * Like the real API, a requested card gets no row.
 */
export function balancesRoute(url: URL, isCreditCardId: (conta: unknown) => boolean): Response {
  const ids = requestedAccountIds(url);
  const to = url.searchParams.get('fim') ?? '';
  const movements = seededMovements().filter((m) => m.date <= to);
  const sumRows: AccountBalanceSum[] = ids.filter((id) => !isCreditCardId(id)).map((conta) => {
    const own = movements.filter((m) => m.conta === conta);
    return {
      conta,
      projetado: total(own),
      confirmado: total(own.filter((m) => CONFIRMED_LABELS.includes(m.status))),
    };
  });
  const response: AccountBalancesResponse = { sum: sumRows };
  return json<'GET /v2/lancamentos'>(response);
}
