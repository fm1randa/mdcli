import type { AccountBank } from './account.js';

/** What the bank side knows of an account, the values the web's new account form starts from. */
interface ConnectionAccountCreationInfo {
  accountName?: string;
  /** A savings account, which the web does not offer to create. */
  savings?: boolean;
  balance?: number;
  balanceDueDate?: string;
  balanceCloseDate?: string;
  creditLimit?: number;
  plastics?: string[];
}

/** One account row of a Connection (GET /v1/integracao/connections). */
interface ConnectionAccount {
  /** The bank side's account ID. */
  id: number;
  /** The Meu Dinheiro Account, when linked. */
  conta?: number;
  type?: string;
  /** The web offers to create the Account of an unlinked row only at 1. */
  status?: number;
  autoImport?: boolean;
  creationInfo?: ConnectionAccountCreationInfo | null;
  /**
   * The new Bank Transactions the web's import badge shows. The real GET rarely
   * sends it (the web gets it from the sync PUT), so it stays optional.
   */
  summary?: unknown;
  /** False when the bank side suspended this account's Sync (the web's "Sincronização suspensa"). */
  canLoadTransactions?: boolean;
  /** ISO timestamp of the bank side's last check of this account. */
  lastVerifiedAt?: string | null;
}

/** A field the web's connection form asks for, to sign in at the bank. */
interface ConnectorCredential {
  name?: string;
  type?: string;
}

/** The bank connector behind a Connection. */
interface Connector {
  id?: number;
  name?: string;
  icon?: string;
  /** The bank the web's new account form fills in. */
  banco?: AccountBank;
  /** False when the connector is down; null when the bank side does not say. */
  status?: boolean | null;
  /** False when the connector works with failures; null like `status`. */
  stable?: boolean | null;
  /** True when the bank side syncs by itself, so the web shows nextUpdateAt. */
  auto?: boolean;
  /** The service behind the connector (e.g. pluggy). */
  engine?: string;
  isOpenFinance?: boolean;
  credentials?: ConnectorCredential[];
}

/** A bank connection and the accounts it carries. */
interface Connection {
  id: number;
  status?: string;
  /** How the last Sync ran (e.g. SUCCESS, PARTIAL_SUCCESS), independent of `status`. */
  executionStatus?: string | null;
  /** The bank side's description of the status, the text the web shows. */
  statusDescription?: string | null;
  /** ISO timestamp of the last finished Sync. */
  lastUpdatedAt?: string | null;
  /** ISO timestamp of the next automatic Sync. */
  nextUpdateAt?: string | null;
  connector?: Connector;
  accounts?: ConnectionAccount[];
  /** How far back from the latest date markImported still marks. */
  markImportedWindowDays?: number;
  /** Seconds between two status checks, as in SyncRequestResponse. */
  statusCheckWindow?: number;
}

export type ConnectionsResponse = Connection[];

/** The answer to PUT /v1/integracao/connection/update/:id. */
export interface SyncRequestResponse {
  id?: number;
  status?: string;
  /** Seconds the web waits before checking the connection again (5 when absent). */
  statusCheckWindow?: number;
}

/** d expense, r income, t transfer: the key of the AI token. */
type SuggestionKind = 'd' | 'r' | 't';
/** The `_ca.c` buckets: d expense, r income, te incoming transfer, ts outgoing transfer (web `ja` map). */
type SuggestionBucketKey = 'd' | 'r' | 'te' | 'ts';

/** A keyword: its id (`k`), its label (`v`) and its group (`g`). */
interface Keyword {
  k: string | number;
  v?: string;
  g?: string | number;
}

interface SuggestedField {
  v?: unknown;
  /** The keywords the suggestion came from. The CLI does not read them. */
  k?: readonly Keyword[];
}

interface SuggestionBucket {
  categoria?: SuggestedField & { v: string };
  [field: string]: SuggestedField | undefined;
}

/** One learned keyword of the row: the web reads `k` as the keyword, `d` and `r` as field names. */
interface LearnedKeyword {
  k: Keyword;
  /** Fields the keyword already fills by default. */
  d?: readonly string[];
  /** Fields the keyword is restricted to; the others ignore it. Null in every real row seen (2026-11-30). */
  r?: readonly string[] | null;
}

interface CategoryAnnotation {
  /** The AI token for one kind. The row sends a string array. */
  ait?: Partial<Record<SuggestionKind, readonly string[]>>;
  /** True when the suggestion is a transfer. */
  st?: boolean;
  /** The suggested description the web writes as the row's default. */
  d?: string;
  /** Learned keywords. The CLI does not read them. */
  t?: readonly LearnedKeyword[];
  /** Suggested fields by bucket. A transfer reads `te` (value >= 0) or `ts` (value < 0), and `contaT` there. */
  c?: Partial<Record<SuggestionBucketKey, SuggestionBucket>>;
}

/** One row of GET /v1/integracao/account/:connectionAccount/transactions. */
interface BankTransaction {
  integrationId?: string;
  descricao?: string;
  valor?: number;
  data?: string;
  moeda?: number;
  _ca?: CategoryAnnotation;
}

/** A bank statement: one connection account's transactions for a period. */
export interface BankStatementResponse {
  inicio?: string;
  fim?: string;
  saldo?: number;
  lancamentos?: BankTransaction[];
}
