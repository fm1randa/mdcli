import { expect, test } from 'bun:test';
import { asTransfer } from '../src/commands/entries/import/transfer.js';

test('an import transfer of zero goes out of the statement account, as the web sends it (S.valorPrevisto > 0, mdb.js 21068)', () => {
  const entry: Record<string, unknown> = { tipo: 't', conta: 201 };
  asTransfer(entry, 0, 204);
  expect(entry).toEqual({ conta: 201, transferencia: true, contaT: 204, contaOrigem: 201, contaDestino: 204 });
});
