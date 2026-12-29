// GET /v2/lancamentos/relatorios/fluxo_caixa for scripts/mock-api.ts (the web's Fluxo de caixa report, #532).
import { asRecord } from '../src/lib/payload.js';
import type { CashFlowMovementRow } from '../src/types/index.js';
import { parseInteger } from '../src/utils/parse.js';
import { seededMovements, total, type Movement } from './mock-balances.js';
import { badRequest, json } from './mock-http.js';

export const CASH_FLOW_PATH = '/api/v2/lancamentos/relatorios/fluxo_caixa';

// What only this report adds up: the projection of an open invoice, an outflow of the account that
// pays the card, and an overdue entry nobody confirmed. Both after every month the list steps read.
const REPORT_ONLY: readonly Movement[] = [
  { conta: 201, tipo: 'd', valor: -180, date: '2027-01-16', status: 'agendado' },
  { conta: 201, tipo: 'd', valor: -60, date: '2026-12-20', status: 'pendente' },
  { conta: 201, tipo: 'r', valor: 500, date: '2027-02-05', status: 'agendado' },
];

const STATUS_BITS: Readonly<Record<string, number>> = { pendente: 1, confirmado: 2, nconciliado: 2, conciliado: 4, agendado: 8 };
const DATE_LENGTH: Readonly<Record<string, number>> = { day: 10, month: 7, year: 4 };

/** Every account but the cards, summed up to `fim`; with `inicio`, from it on and split by period and type. */
export function cashFlowRoute(url: URL, isCreditCardId: (conta: unknown) => boolean): Response {
  const query = url.searchParams;
  const from = query.get('inicio');
  const to = query.get('fim');
  const status = parseInteger(query.get('status') ?? '');
  const config = asRecord(JSON.parse(query.get('config') ?? 'null'));
  if (to === null || status === undefined || query.get('finalidade') !== '1' || config?.groupBy !== 'conta') {
    return badRequest('fim, status, finalidade=1 and config.groupBy=conta are required');
  }
  const kept = [...seededMovements(), ...REPORT_ONLY].filter(
    (m) => !isCreditCardId(m.conta) && m.date <= to && (from === null || m.date >= from) && ((STATUS_BITS[m.status] ?? 0) & status) !== 0
  );
  if (from === null) {
    const sums = Map.groupBy(kept, (m) => m.conta);
    const rows = [...sums].map(([conta, own]) => ({ conta, projetado: total(own) }));
    return json<'GET /v2/lancamentos/relatorios/fluxo_caixa'>({ sum: rows });
  }
  const length = DATE_LENGTH[String(config.groupByData)];
  if (length === undefined || config.groupByTipo !== true) return badRequest('config.groupByData and config.groupByTipo are required');
  const groups = Map.groupBy(kept, (m) => `${m.conta}|${m.date.slice(0, length)}|${m.tipo}`);
  const rows = [...groups.values()].flatMap((own): CashFlowMovementRow[] => {
    const [first] = own;
    return first ? [{ conta: first.conta, data: first.date.slice(0, length), tipo: first.tipo, projetado: total(own) }] : [];
  });
  return json<'GET /v2/lancamentos/relatorios/fluxo_caixa'>({ sum: rows });
}
