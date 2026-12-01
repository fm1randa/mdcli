import chalk from 'chalk';
import { t } from '../lib/i18n/index.js';
import { toLocalDateString, today } from '../lib/dates.js';

/** The executionStatus of a Sync that ran without problems; any other value is not a clean success. */
const CLEAN_EXECUTION = 'SUCCESS';

/** What the connections payload says about how a Connection last synced. A field it did not send stays null. */
export interface ConnectionHealth {
  status: string | null;
  executionStatus: string | null;
  statusDescription: string | null;
  lastUpdatedAt: string | null;
  /** The connection account's `canLoadTransactions`; false is the web's "Sincronização suspensa". */
  canLoadTransactions: boolean | null;
}

/** True when the payload names an executionStatus other than SUCCESS. An absent one is not a problem. */
export function executionIssue(executionStatus: string | null): boolean {
  return executionStatus !== null && executionStatus !== CLEAN_EXECUTION;
}

function parsed(iso: string | null): Date | null {
  if (iso === null) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** An ISO timestamp as local `YYYY-MM-DD HH:mm`, or null when absent or unreadable. */
export function localTimestamp(iso: string | null): string | null {
  const date = parsed(iso);
  if (date === null) return null;
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${toLocalDateString(date)} ${hours}:${minutes}`;
}

/** `UPDATED (PARTIAL_SUCCESS)`, with the description on its own line, for a table cell. */
export function statusLabel(
  health: Pick<ConnectionHealth, 'status' | 'executionStatus' | 'statusDescription'>,
): string | null {
  const head = [health.status, health.executionStatus === null ? null : `(${health.executionStatus})`]
    .filter((part) => part !== null)
    .join(' ');
  const label = [head, health.statusDescription ?? ''].filter((line) => line !== '').join('\n');
  return label === '' ? null : label;
}

/** Why the statement may be incomplete, like the web's import dialog (`warnLateConn`) and connection labels. */
function healthWarnings(connectionId: number, health: ConnectionHealth): string[] {
  const warnings: string[] = [];
  if (health.status === 'OUTDATED') warnings.push(t('importWarnConnectionOutdated', connectionId));
  const updated = parsed(health.lastUpdatedAt);
  if (updated !== null && toLocalDateString(updated) < today()) {
    warnings.push(t('importWarnConnectionNotToday', connectionId, localTimestamp(health.lastUpdatedAt) ?? ''));
  }
  if (executionIssue(health.executionStatus)) {
    const detail = health.statusDescription === null ? '' : `: ${health.statusDescription}`;
    warnings.push(t('importWarnConnectionExecution', connectionId, `${health.executionStatus ?? ''}${detail}`));
  }
  if (health.canLoadTransactions === false) warnings.push(t('importWarnCannotLoadTransactions', connectionId));
  return warnings;
}

/** Prints each warning on stderr, so `--json` output on stdout stays clean. */
export function warnConnectionHealth(connectionId: number, health: ConnectionHealth): void {
  for (const warning of healthWarnings(connectionId, health)) {
    console.error(chalk.yellow('⚠'), warning);
  }
}
