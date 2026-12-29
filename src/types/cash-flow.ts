/** One row of an account's sum in GET /v2/lancamentos/relatorios/fluxo_caixa. */
export interface CashFlowBalanceRow {
  /** The account ID, or `residuo` for what is left of the budget goals. */
  conta: number | string;
  /** Signed: an outflow is negative. */
  projetado: number;
}

/** The same row split by period and type, when the request carries `inicio`. */
export interface CashFlowMovementRow extends CashFlowBalanceRow {
  /** `YYYY-MM-DD`, `YYYY-MM` or `YYYY`, by the grouping asked for. */
  data: string;
  /** `d` and `ts` (transfer out) are outflows; `r` and `te` (transfer in), inflows. */
  tipo?: string | null;
}
