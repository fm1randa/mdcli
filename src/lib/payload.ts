// Readers for untyped API payloads: a field of the wrong type becomes null, never a guess.
import { parseId } from '../utils/parse.js';

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  // eslint-disable-next-line local/no-type-assertion -- typeof object narrows to object, which tsc does not index by string; the guard above rules out null and arrays.
  return value as Record<string, unknown>;
}

export function textOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** A string with at least one character (`ndocumento` comes as "" when there is none). */
export function nonEmptyTextOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

export function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
}

/** A JS integer only. Connection payload ids are numbers. */
export function integerOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

/** An id as a JS integer or as a positive decimal-integer string (`_ca` and the AI send strings). */
export function idOrNull(value: unknown): number | null {
  if (typeof value === 'number') return Number.isInteger(value) ? value : null;
  if (typeof value === 'string') return parseId(value) ?? null;
  return null;
}

export function booleanOrNull(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

/** What the connections payload says about how a Connection last synced. A field it did not send stays null. */
export interface ConnectionHealth {
  status: string | null;
  executionStatus: string | null;
  statusDescription: string | null;
  lastUpdatedAt: string | null;
  /** `nextUpdateAt`, only when the connector syncs by itself (`auto`), as the web shows it. */
  nextAutoUpdateAt: string | null;
  /** The connection account's `canLoadTransactions`; false is the web's "Sincronização suspensa". */
  canLoadTransactions: boolean | null;
}

/** A connection account's `canLoadTransactions` (`accounts[]` of a Connection). */
export function canLoadTransactions(account: Record<string, unknown> | null): boolean | null {
  return booleanOrNull(account?.canLoadTransactions);
}

/** The health fields of one Connection of GET /v1/integracao/connections and, when given, one of its connection accounts. */
export function readConnectionHealth(
  connection: Record<string, unknown>,
  account: Record<string, unknown> | null,
): ConnectionHealth {
  return {
    status: textOrNull(connection.status),
    executionStatus: textOrNull(connection.executionStatus),
    statusDescription: textOrNull(connection.statusDescription),
    lastUpdatedAt: textOrNull(connection.lastUpdatedAt),
    nextAutoUpdateAt: asRecord(connection.connector)?.auto === true ? textOrNull(connection.nextUpdateAt) : null,
    canLoadTransactions: canLoadTransactions(account),
  };
}
