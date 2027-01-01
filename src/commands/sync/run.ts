import chalk from 'chalk';
import { ContractError } from '../../lib/api/contract.js';
import type { ReadAccount } from '../../lib/api/registry-contract.js';
import { fetchAccounts, fetchConnections, requestSync } from '../../lib/api.js';
import { integerOrNull, numberOrNull, readConnectionHealth, textOrNull, type ConnectionHealth } from '../../lib/payload.js';
import { parseInteger } from '../../utils/parse.js';
import { exitAfterFlush, exitWithError } from '../../utils/action.js';
import { logger } from '../../utils/logger.js';
import { t } from '../../lib/i18n/index.js';
import { promptConfirmation } from '../../utils/prompt.js';
import { resolveReferenceOrThrow } from '../../lib/reference.js';
import { accountConnection, connectionList } from '../connection.js';
import { printSyncList, toSyncList, type SyncListConnection } from './list.js';
import type { SyncRequestResponse } from '../../types/index.js';
import { executionIssue, stuckSyncWarning } from '../connection-health.js';
import { DEFAULT_STATUS_CHECK_WINDOW_SECONDS, MS_PER_SECOND } from '../../lib/timeouts.js';

interface RunOptions {
  yes?: boolean;
  json?: boolean;
  timeout?: string;
}

interface WaitResult {
  payload: unknown;
  timedOut: boolean;
  waited: boolean;
}

/** Connection id to its health before the Sync. */
type SyncTargets = Map<number, ConnectionHealth>;

/** Every Connection from the payload, once, in first-seen order. Not an Account lookup. */
function everyConnection(payload: unknown): SyncTargets {
  const targets: SyncTargets = new Map();
  for (const connection of connectionList(payload)) {
    const id = integerOrNull(connection.id);
    if (id !== null) targets.set(id, readConnectionHealth(connection, null));
  }
  return targets;
}

async function accountTarget(target: string): Promise<SyncTargets> {
  const accountId = (await resolveReferenceOrThrow('accounts', target, 'read')).id;
  const { connectionId, health } = await accountConnection(accountId);
  return new Map([[connectionId, health]]);
}

/** Why no Sync is requested for the connections already UPDATING, for which the web offers no Sync. Null when there is none. */
function alreadyUpdating(targets: SyncTargets): { ids: number[]; message: string } | null {
  const updating = [...targets].filter(([, health]) => health.status === 'UPDATING');
  if (updating.length === 0) return null;
  const ids = updating.map(([id]) => id);
  const stuck = updating.map(([id, health]) => stuckSyncWarning(id, health)).filter((warning) => warning !== null);
  return { ids, message: [t('syncAlreadyUpdating', ids.join(', ')), ...stuck].join(' ') };
}

function confirmation(ids: number[]): string {
  const [first, ...others] = ids;
  const message = first !== undefined && others.length === 0 ? t('syncConfirmationOne', first) : t('syncConfirmationMany', ids.join(', '));
  return chalk.yellow(message);
}

function parseTimeout(value: string | undefined): number {
  const timeout = value === undefined ? undefined : parseInteger(value, 0);
  if (timeout === undefined) exitWithError(t('errorSyncTimeoutInvalid', value ?? ''));
  return timeout;
}

/** The web's statusCheckWindow, defaulting to 5s and never below 10ms. */
function statusCheckWindowSeconds(responses: (SyncRequestResponse | undefined)[]): number {
  const windows = responses.flatMap((response) => {
    const window = numberOrNull(response?.statusCheckWindow);
    return window !== null && window > 0 ? [Math.max(window, 0.01)] : [];
  });
  return windows.length === 0 ? DEFAULT_STATUS_CHECK_WINDOW_SECONDS : Math.max(...windows);
}

function updatingIds(payload: unknown, ids: number[]): number[] {
  const updating: number[] = [];
  for (const connection of connectionList(payload)) {
    const id = integerOrNull(connection.id);
    if (id !== null && ids.includes(id) && textOrNull(connection.status) === 'UPDATING') updating.push(id);
  }
  return updating;
}

function reportInfo(message: string, json: boolean): void {
  if (json) console.error(message);
  else logger.info(message);
}

function reportWarning(message: string, json: boolean): void {
  if (json) console.error(message);
  else logger.warning(message);
}

function reportUpdating(connections: SyncListConnection[], json: boolean): void {
  const updating = connections.flatMap((connection) =>
    connection.status === 'UPDATING' && connection.id !== null ? [connection.id] : [],
  );
  if (updating.length === 0) return;
  const message = updating.length === 1
    ? t('syncUpdatingOne', String(updating[0]))
    : t('syncUpdatingMany', updating.join(', '));
  reportWarning(message, json);
}

const FINAL_STATUSES = new Set(['UPDATED', 'OUTDATED']);
const ACTION_STATUSES = new Set(['WAITING_USER_INPUT', 'WAITING_USER_ACTION']);

/**
 * The web finishes a Sync only on UPDATED/OUTDATED; the rest needs action or failed.
 * A final status whose executionStatus is not SUCCESS (e.g. PARTIAL_SUCCESS) finished with problems.
 */
function reportFinalStatuses(connections: SyncListConnection[], json: boolean): void {
  const rows = connections.flatMap((connection) =>
    connection.id === null ? [] : [{
      id: connection.id,
      status: connection.status ?? t('notSet'),
      execution: connection.executionStatus,
      description: connection.statusDescription,
    }]);
  const ended = rows.filter((row) => FINAL_STATUSES.has(row.status));
  const final = ended.filter((row) => !executionIssue(row.execution));
  const issues = ended.filter((row) => executionIssue(row.execution));
  const action = rows.filter((row) => ACTION_STATUSES.has(row.status));
  const failed = rows.filter((row) => !FINAL_STATUSES.has(row.status) && !ACTION_STATUSES.has(row.status));
  const lines = (group: typeof rows) => group.map((row) => `${row.id} ${row.status}`).join(', ');

  if (final.length === 1) {
    reportInfo(t('syncFinishedOne', String(final[0]?.id), final[0]?.status ?? t('notSet')), json);
  } else if (final.length > 1) {
    reportInfo(t('syncFinishedMany', lines(final)), json);
  }
  if (issues.length > 0) {
    const detail = issues.map((row) =>
      `${row.id} ${row.status} (${row.execution ?? ''})${row.description === null ? '' : `: ${row.description}`}`);
    reportWarning(t('syncFinishedWithIssues', detail.join(', ')), json);
  }
  if (action.length === 1) {
    reportWarning(t('syncNeedsActionOne', String(action[0]?.id), action[0]?.status ?? t('notSet')), json);
  } else if (action.length > 1) {
    reportWarning(t('syncNeedsActionMany', lines(action)), json);
  }
  if (failed.length === 1) {
    reportWarning(t('syncFailedOne', String(failed[0]?.id), failed[0]?.status ?? t('notSet')), json);
  } else if (failed.length > 1) {
    reportWarning(t('syncFailedMany', lines(failed)), json);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function reportWaiting(updating: number[], timeoutSeconds: number, json: boolean): void {
  const message = updating.length === 1
    ? t('syncWaitingOne', String(updating[0]), timeoutSeconds)
    : t('syncWaitingMany', updating.join(', '), timeoutSeconds);
  reportInfo(message, json);
}

function reportStillUpdating(updating: number[], elapsedSeconds: number, json: boolean): void {
  const message = updating.length === 1
    ? t('syncStillUpdatingOne', String(updating[0]), elapsedSeconds)
    : t('syncStillUpdatingMany', updating.join(', '), elapsedSeconds);
  reportInfo(message, json);
}

function reportTimedOut(updating: number[], timeoutSeconds: number, json: boolean): void {
  const message = updating.length === 1
    ? t('syncTimedOutOne', String(updating[0]), timeoutSeconds)
    : t('syncTimedOutMany', updating.join(', '), timeoutSeconds);
  reportWarning(message, json);
}

async function waitForFinalStatus(
  ids: number[],
  first: unknown,
  intervalSeconds: number,
  timeoutSeconds: number,
  json: boolean,
): Promise<WaitResult> {
  let payload = first;
  let updating = updatingIds(payload, ids);
  if (updating.length === 0 || timeoutSeconds === 0) {
    return { payload, timedOut: false, waited: false };
  }

  reportWaiting(updating, timeoutSeconds, json);
  const start = performance.now();
  const deadline = start + timeoutSeconds * MS_PER_SECOND;

  while (updating.length > 0) {
    const remaining = deadline - performance.now();
    if (remaining <= 0) {
      reportTimedOut(updating, timeoutSeconds, json);
      return { payload, timedOut: true, waited: true };
    }
    await sleep(Math.min(intervalSeconds * MS_PER_SECOND, remaining));
    payload = await fetchConnections();
    updating = updatingIds(payload, ids);
    if (updating.length > 0) {
      const elapsedSeconds = Math.max(1, Math.round((performance.now() - start) / MS_PER_SECOND));
      reportStillUpdating(updating, elapsedSeconds, json);
    }
  }

  return { payload, timedOut: false, waited: true };
}

/** The accounts that name the result. The Sync was already requested, so an answer in another format says which Connections it reached. */
async function accountsAfterSync(ids: readonly number[]): Promise<ReadAccount[]> {
  try {
    return (await fetchAccounts()).items;
  } catch (error) {
    if (!(error instanceof ContractError)) throw error;
    throw new Error(t('syncAlreadyUpdated', error.fields.trim(), ids.join(', ')), { cause: error });
  }
}

export async function runAction(target: string, options: RunOptions): Promise<void> {
  if (options.json && !options.yes) {
    exitWithError(t('errorSyncRequiresYes'));
  }
  const timeoutSeconds = parseTimeout(options.timeout);

  // "all" is the set of Connection ids. It is not an Account name or alias.
  const targets = target === 'all' ? everyConnection(await fetchConnections()) : await accountTarget(target);
  if (targets.size === 0) {
    if (options.json) {
      console.log(JSON.stringify({ requested: true, timedOut: false, connections: [] }, null, 2));
    } else {
      logger.info(t('syncNoConnections'));
    }
    return;
  }

  const skipped = alreadyUpdating(targets);
  const ids = [...targets.keys()].filter((id) => !skipped?.ids.includes(id));
  if (skipped !== null) {
    if (ids.length === 0) exitWithError(skipped.message);
    reportWarning(skipped.message, options.json === true);
  }

  if (!options.yes) {
    const confirmed = await promptConfirmation(confirmation(ids));
    if (!confirmed) {
      logger.info(t('syncCancelled'));
      await exitAfterFlush(0);
    }
  }

  const updated: number[] = [];
  const responses: (SyncRequestResponse | undefined)[] = [];
  try {
    for (const id of ids) {
      responses.push(await requestSync(id));
      updated.push(id);
    }
  } catch (error) {
    if (target !== 'all') throw error;
    const reason = error instanceof Error ? error.message : t('unknownError');
    const done = updated.length === 0 ? t('syncNone') : updated.join(', ');
    throw new Error(t('syncAlreadyUpdated', reason, done), { cause: error });
  }

  const intervalSeconds = statusCheckWindowSeconds(responses);
  const after = await waitForFinalStatus(ids, await fetchConnections(), intervalSeconds, timeoutSeconds, options.json === true);
  const connections = toSyncList(after.payload, await accountsAfterSync(ids)).filter(
    (connection) => connection.id !== null && ids.includes(connection.id),
  );

  if (options.json) {
    console.log(JSON.stringify({ requested: true, connections, timedOut: after.timedOut }, null, 2));
  } else {
    printSyncList(connections);
  }

  if (!after.waited) reportUpdating(connections, options.json === true);
  else if (!after.timedOut) reportFinalStatuses(connections, options.json === true);

  if (after.timedOut) await exitAfterFlush(1);
}
