// GET /v2/lancamentos type=sum by category, month and type for scripts/mock-api.ts (the web's Evolução por Categoria, #543).
import { asRecord } from '../src/lib/payload.js';
import type { CategoryEvolutionSumRow } from '../src/types/index.js';
import { parseInteger } from '../src/utils/parse.js';
import { total } from './mock-balances.js';
import { seededPurchases } from './mock-cards.js';
import { SEEDED_ENTRIES } from './mock-entry-seed.js';
import { badRequest, json, requestedAccountIds } from './mock-http.js';

const TYPE_BITS = { d: 1, r: 2 } as const;

export function isCategoryEvolution(url: URL): boolean {
  return asRecord(JSON.parse(url.searchParams.get('sum') ?? 'null'))?.groupBy === 'categoria';
}

/** The seeded income, expenses and card purchases: a purchase by its invoice's due date in cash, every entry by its competence date in accrual. */
export function categoryEvolutionRoute(url: URL, parentOf: (id: number) => number | null | undefined): Response {
  const query = url.searchParams;
  const from = query.get('inicio');
  const to = query.get('fim');
  const types = parseInteger(query.get('tipoLancamento') ?? '');
  const regime = query.get('regime');
  if (from === null || to === null || types === undefined || !['ca', 'co'].includes(regime ?? '')) {
    return badRequest('inicio, fim, tipoLancamento and regime are required');
  }
  const accounts = query.has('contas') ? requestedAccountIds(url) : null;
  const items = [...Object.values(SEEDED_ENTRIES), ...seededPurchases()].flatMap((entry) => {
    const { conta, tipo, valor, categoria, dataPrevista, dataCompetencia } = entry;
    const date = String(regime === 'co' ? (dataCompetencia ?? dataPrevista) : dataPrevista);
    if ((tipo !== 'd' && tipo !== 'r') || (types & TYPE_BITS[tipo]) === 0) return [];
    if (date < from || date > to || (accounts !== null && !accounts.includes(conta))) return [];
    return [{ tipo, valor, categoria: categoria ?? 0, data: date.slice(0, 7) }];
  });
  const groups = Map.groupBy(items, ({ tipo, categoria, data }) => `${tipo}|${categoria}|${data}`);
  const sum = [...groups.values()].flatMap((own): CategoryEvolutionSumRow[] => {
    const [first] = own;
    if (!first) return [];
    const { tipo, categoria, data } = first;
    return [{ tipo, categoria, categoriaPai: parentOf(categoria) ?? 0, data, projetado: total(own) }];
  });
  return json<'GET /v2/lancamentos'>({ sum });
}
