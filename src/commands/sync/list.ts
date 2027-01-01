import { logger } from '../../utils/logger.js';
import { t } from '../../lib/i18n/index.js';
import { cell } from '../../utils/text.js';
import { fetchAccounts, fetchConnections } from '../../lib/api.js';
import { asRecord, booleanOrNull, canLoadTransactions, integerOrNull, readConnectionHealth, textOrNull } from '../../lib/payload.js';
import { connectionList } from '../connection.js';
import { localTimestamp, statusLabel, stuckSyncWarning } from '../connection-health.js';
import type { ReadAccount } from '../../lib/api/registry-contract.js';
import { newTable } from '../../utils/table.js';

interface SyncListAccount {
  connectionAccount: number | null;
  accountId: number | null;
  accountName: string | null;
  type: string | null;
  /** False when the bank side suspended this account's Sync. */
  canLoadTransactions: boolean | null;
  lastVerifiedAt: string | null;
}

export interface SyncListConnection {
  id: number | null;
  status: string | null;
  accounts: SyncListAccount[];
  executionStatus: string | null;
  statusDescription: string | null;
  lastUpdatedAt: string | null;
  nextUpdateAt: string | null;
  connectorName: string | null;
  isOpenFinance: boolean | null;
}

/** A field the connections payload did not send stays null. Names come only from the account registry. */
export function toSyncList(payload: unknown, accounts: ReadAccount[]): SyncListConnection[] {
  const accountNames = new Map(accounts.map((account) => [account.id, account.nome]));
  return connectionList(payload).map((connection) => {
    const rows = connection.accounts;
    const accountsOnConnection = Array.isArray(rows) ? rows : [];
    const connector = asRecord(connection.connector);
    const health = readConnectionHealth(connection, null);
    return {
      id: integerOrNull(connection.id),
      status: health.status,
      accounts: accountsOnConnection.map((row): SyncListAccount => {
        const record = asRecord(row);
        const accountId = integerOrNull(record?.conta);
        return {
          connectionAccount: integerOrNull(record?.id),
          accountId,
          accountName: accountId === null ? null : (accountNames.get(accountId) ?? null),
          type: textOrNull(record?.type),
          canLoadTransactions: canLoadTransactions(record),
          lastVerifiedAt: textOrNull(record?.lastVerifiedAt),
        };
      }),
      executionStatus: health.executionStatus,
      statusDescription: health.statusDescription,
      lastUpdatedAt: health.lastUpdatedAt,
      nextUpdateAt: textOrNull(connection.nextUpdateAt),
      connectorName: textOrNull(connector?.name),
      isOpenFinance: booleanOrNull(connector?.isOpenFinance),
    };
  });
}

export async function listAction(options: { json?: boolean }): Promise<void> {
  const payload: unknown = await fetchConnections();
  // The connections payload has no account name; the registry does.
  const accounts = await fetchAccounts();
  const connections = toSyncList(payload, accounts.items);

  if (options.json) {
    console.log(JSON.stringify({ connections }, null, 2));
    return;
  }

  printSyncList(connections);
  for (const connection of connectionList(payload)) {
    const id = integerOrNull(connection.id);
    const stuck = id === null ? null : stuckSyncWarning(id, readConnectionHealth(connection, null));
    if (stuck !== null) logger.warning(stuck);
  }
}

/** Same table as `sync list`: one row per connection account, or one for a connection with none. */
export function printSyncList(connections: SyncListConnection[]): void {
  const table = newTable({
    head: [
      t('syncConnectionColumn'),
      t('labelStatus'),
      t('syncLastUpdateColumn'),
      t('labelType'),
      t('syncConnectionAccountColumn'),
      t('labelAccount'),
    ],
    style: { head: ['cyan'] },
  });

  for (const connection of connections) {
    const status = statusLabel(connection);
    const lastUpdate = cell(localTimestamp(connection.lastUpdatedAt));
    // A connection with no connection account (e.g. a failed setup) still shows its status.
    if (connection.accounts.length === 0) {
      table.push([cell(connection.id), cell(status), lastUpdate, cell(null), cell(null), cell(null)]);
    }
    for (const account of connection.accounts) {
      table.push([
        cell(connection.id),
        cell(account.canLoadTransactions === false ? suspended(status) : status),
        lastUpdate,
        cell(account.type),
        cell(account.connectionAccount),
        accountLabel(account),
      ]);
    }
  }

  logger.header(t('syncConnectionsHeader', connections.length));
  console.log(table.toString());
}

/** The web's "Sincronização suspensa" on the row of an account whose Sync the bank side suspended. */
function suspended(status: string | null): string {
  return status === null ? t('syncSuspended') : `${status}\n${t('syncSuspended')}`;
}

/** Name from the registry, or that the bank account has no Account. Never a guessed name. */
function accountLabel(account: SyncListAccount): string {
  if (account.accountId === null && account.accountName === null) return t('syncNoAccount');
  return cell(account.accountName);
}
