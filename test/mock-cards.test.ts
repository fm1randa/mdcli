import { describe, expect, test } from 'bun:test';
import { cardsRoute } from '../scripts/mock-cards.js';
import { defined } from './defined.js';

// The fields the real API was seen sending on 2026-12-28 (#514). A field the mock leaves out hides a
// contract that names it wrong.
async function answer(path: string): Promise<unknown> {
  return defined(cardsRoute(new Request(`http://mock/api${path}`), `/api${path}`, () => true, () => 1000), path).json();
}

describe('the mock answers a card like the real API', () => {
  test.each([202, 207])('the invoice of card %i, its resumo and each of its items', async (card) => {
    const due = card === 207 ? '2026-03-16' : '2026-01-16';
    const invoice = await answer(`/v1/cartoes/${card}/fatura/${due}`) as { resumo: object; lancamentos: object[] };

    expect(Object.keys(invoice)).toEqual(expect.arrayContaining(['conta', 'pagamentos', 'pagamentosAgendados', 'conciliado', 'nconciliado', 'totalFixo', 'disponivel']));
    expect(Object.keys(invoice.resumo)).toEqual(expect.arrayContaining(['transferencias', 'totalFaturaAtual', 'totalFixo']));
    expect(invoice.lancamentos).toHaveLength(2);
    for (const item of invoice.lancamentos) {
      expect(Object.keys(item)).toEqual(expect.arrayContaining(['dataPrevista', 'dataEfetiva', 'dataCompetencia', 'valorPrevisto', 'valorEfetivo', 'conta', 'plastico', 'tags']));
      expect(item).toMatchObject({ conta: card, dataPrevista: due });
    }
  });

  test('a future installment', async () => {
    expect(await answer('/v1/cartoes/202/parcelasFuturas')).toMatchObject([
      { dataCompetencia: '2026-02-16', dataPrevista: '2026-02-16', valorPrevisto: -250, conta: 202, plastico: null, agenda: { quantidade: 6 } },
    ]);
  });
});
