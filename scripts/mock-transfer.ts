import type { BankStatementResponse } from '../src/types/index.js';

// Issue #366: a statement whose rows the server marks as transfers (`_ca.st`). The rule sits in
// `_ca.c.te` (value >= 0) or `_ca.c.ts` (value < 0) and names the other Account in `contaT`, like
// the web's `ja` map. Poupança Teste (204) is linked to connection account 306; Conta Teste (201)
// is the other side. 30 is Transferência (t). Fictional ids only.

export const TRANSFER_CONNECTION_ACCOUNT = 306;

export const TRANSFER_STATEMENT: BankStatementResponse = {
  inicio: '2026-10-01',
  fim: '2026-10-20',
  saldo: 75,
  lancamentos: [
    {
      integrationId: 'dddddddd-4444-4000-8000-000000000004',
      descricao: 'Ted Recebida',
      valor: 15,
      data: '2026-10-07',
      moeda: 1,
      _ca: {
        st: true,
        c: { te: { categoria: { v: '30' }, descricao: { v: 'Da Conta Teste' }, contaT: { v: 201 } } },
      },
    },
    {
      integrationId: 'eeeeeeee-5555-4000-8000-000000000005',
      descricao: 'Ted Enviada',
      valor: -40,
      data: '2026-10-08',
      moeda: 1,
      _ca: {
        st: true,
        c: { ts: { categoria: { v: '30' }, descricao: { v: 'Para a Conta Teste' }, contaT: { v: 201 } } },
      },
    },
  ],
};
