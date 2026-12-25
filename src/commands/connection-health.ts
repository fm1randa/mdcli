import chalk from 'chalk';
import { t } from '../lib/i18n/index.js';
import { nowMs, toLocalDateString, today } from '../lib/dates.js';
import { STUCK_SYNC_AGE_MS } from '../lib/timeouts.js';
import type { ConnectionHealth } from '../lib/payload.js';

/** The executionStatus of a Sync that ran without problems; any other value is not a clean success. */
const CLEAN_EXECUTION = 'SUCCESS';

/** True when the payload names an executionStatus other than SUCCESS. An absent one is not a problem. */
export function executionIssue(executionStatus: string | null): boolean {
  return executionStatus !== null && executionStatus !== CLEAN_EXECUTION;
}

function parsed(iso: string | null): Date | null {
  if (iso === null) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** A moment as local `YYYY-MM-DD HH:mm`. */
function localMinute(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${toLocalDateString(date)} ${hours}:${minutes}`;
}

/** An ISO timestamp as local `YYYY-MM-DD HH:mm`, or null when absent or unreadable. */
export function localTimestamp(iso: string | null): string | null {
  const date = parsed(iso);
  return date === null ? null : localMinute(date);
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

/** That a connection UPDATING for too long seems stuck, since when, and the next automatic attempt if one is ahead. */
export function stuckSyncWarning(connectionId: number, health: ConnectionHealth, at: number = nowMs()): string | null {
  if (health.status !== 'UPDATING') return null;
  const updated = parsed(health.lastUpdatedAt);
  if (updated === null || at - updated.getTime() < STUCK_SYNC_AGE_MS) return null;
  const next = parsed(health.nextAutoUpdateAt);
  const ahead = next !== null && next.getTime() > at ? localMinute(next) : null;
  return t('syncSeemsStuck', connectionId, localMinute(updated), ahead);
}

/** Why the statement may be incomplete, like the web's import dialog (`warnLateConn`) and connection labels. */
function healthWarnings(connectionId: number, health: ConnectionHealth): string[] {
  const warnings: string[] = [];
  const stuck = stuckSyncWarning(connectionId, health);
  if (stuck !== null) warnings.push(stuck);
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
