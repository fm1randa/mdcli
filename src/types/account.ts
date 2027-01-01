import type { WithNulls } from './api.js';
import type { RecordName } from './record-name.js';

interface AccountTypeMeta {
  id: number;
  nome: string;
  liquidez?: number;
  basico?: boolean;
  grupobp?: number;
  invest?: boolean;
  pj?: boolean;
  /** IDs of the meta.finalidades an account of this type can take. */
  finalidades?: number[];
  /** The sign of the initial balance; null on some types of the real API (#522). */
  sinalSaldoInicial?: number | null;
}

interface AccountGroupMeta {
  id: number;
  nome: string;
}

interface AccountFinalidadeMeta {
  id: number;
  nome: string;
}

export interface AccountMeta {
  tipos: AccountTypeMeta[];
  gruposbp: AccountGroupMeta[];
  finalidades: AccountFinalidadeMeta[];
}

export interface AccountBank {
  id: string;
  nome: string;
  img: string;
  tipo: string[];
}

interface AccountPermissions {
  visivel: boolean;
  acoes: {
    editar: boolean;
    excluir: boolean;
  };
  lancamento?: Record<string, unknown> | null;
}

export interface Account {
  id: number;
  nome: RecordName;
  tipo: string;
  tipoNovo: number;
  classificacaobp?: string;
  status: boolean;
  encerrada: boolean;
  banco?: AccountBank;
  limite?: number;
  exibirBP: boolean;
  apenasTransferencia: boolean;
  dataUltimoExtrato?: string;
  saldoUltimoExtrato?: number;
  liquidez?: number;
  saldoInicial: number;
  moeda: number;
  dataSaldoInicial?: string;
  considerarCarteiraInvestimentos: number;
  permissoes: AccountPermissions;
  criptoGcap?: number;
  connectionAccount?: number;
  connection?: number;
  tipoLimite?: number;
  fechamento?: number;
  contada?: number;
  proximoVencimento?: string | null;
  proximoFechamento?: string;
  finalidade?: number;
  /** Whether the account keeps a PDF password for the Import and for the receipts (`notas`). */
  temSenhaPdf?: { importacao: boolean; notas: boolean };
  supportsFechamentoPosicao?: boolean;
  /** IDs of the savings goals that use the account. */
  metasEconomia?: number[];
}

export interface AccountsResponse {
  meta: AccountMeta;
  items: Account[];
}

export interface NormalizedAccount {
  id: number;
  name: string;
  type: string;
  bank: string | null;
  active: boolean;
  closed: boolean;
}

/** One account's balance as the server sums it (GET /v2/lancamentos type=sum):
 * every Entry up to the day (projetado) or only the confirmed ones (confirmado). */
export interface AccountBalanceSum {
  conta: number;
  projetado: number;
  confirmado: number;
}

/** GET /v2/lancamentos type=sum, grouped by account: one row per requested account. */
export interface AccountBalancesResponse {
  sum: AccountBalanceSum[];
}

/**
 * An account in accounts list --json. balance and projectedBalance are the
 * web app's (confirmed and projected, at balanceDate); null for an account
 * the web shows no balance for (cards, investment portfolios, inactive and not
 * closed, in a currency other than the one selected in the web, or restricted
 * to the user).
 * bankBalance/bankBalanceDate are the last bank statement
 * (saldoUltimoExtrato/dataUltimoExtrato), which can be years old (#67).
 */
export interface AccountWithBalance extends NormalizedAccount {
  balance: number | null;
  projectedBalance: number | null;
  balanceDate: string;
  bankBalance: number | null;
  bankBalanceDate: string | null;
}

/** No balance: saldoUltimoExtrato is an Open Finance statement figure that
 * means nothing as a card balance (real use 2026-10-19). */
export interface NormalizedCard extends NormalizedAccount {
  limit: number | null;
  /** Day of the month the invoice is due. */
  dueDay: number | null;
  nextDueDate: string | null;
  nextClosingDate: string | null;
  /** Closing happens this many days before the due date. */
  closingDaysBeforeDue: number | null;
  /** Account that pays the invoice. */
  paymentAccountId: number | null;
}

export interface CreateAccountPayload {
  nome: string;
  tipoNovo: number;
  saldoInicial: number;
  dataSaldoInicial: string;
  exibirBP: boolean;
  moeda: number;
  liquidez: number;
  banco?: string;
}

/**
 * The whole account back, as the web's edit form and status dialog send it:
 * banco is the bank ID (0 for none in the account edit form, left out for cards
 * and in the status dialog when there is none) and encerrada is left out when
 * the web sets it to undefined (a real status change other than closing).
 */
export type UpdateAccountPayload = Omit<WithNulls<Account>, 'banco' | 'encerrada'> & { banco?: string | 0 | null; encerrada?: boolean };

/** One currency of GET /v1/cadastros/contas/moedas, what the web's `moeda` filter reads (moedaService.disponiveis). */
export interface Currency {
  id: number;
  nome: string;
  simbolo: string;
}
