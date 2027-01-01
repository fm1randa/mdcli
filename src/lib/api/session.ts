import type { AccountBalanceSum } from '../../types/index.js';
import type { ReadAccount } from './registry-contract.js';
import { getAuth } from '../config.js';
import { fetchWebBalances } from '../account-balances.js';
import { loadEntriesPreferences, userCurrency, type EntriesPreferences } from '../entries-preferences.js';
import { DEFAULT_CURRENCY } from '../currencies.js';
import { loadWebConfig, type WebConfig } from '../web-session.js';
import { request } from './request.js';
import { fetchAccounts } from './registry.js';

// Read once per run: the entries preferences, the account restrictions and the import overwrite preference share it.
let webConfig: Promise<WebConfig> | null = null;

/** The web's window.mdconfig; rejects when the session state cannot give it (src/lib/web-session.ts). */
export function fetchWebConfig(): Promise<WebConfig> {
  return (webConfig ??= loadWebConfig((endpoint) => request('GET', endpoint), getAuth()?.uid));
}

let entriesPreferences: Promise<EntriesPreferences> | null = null;

/** Session preferences every lancamentos read merges. Loaded once per run. */
export const loadSessionPreferences = (accounts?: Promise<ReadAccount[]>): Promise<EntriesPreferences> => (entriesPreferences ??= loadEntriesPreferences(fetchWebConfig(), accounts ?? fetchAccounts().then((r) => r.items)));

/** The web's account balances (src/lib/account-balances.ts); `accounts`: every account of the user. */
export const fetchAccountBalances = (accounts: ReadAccount[], end: string): Promise<AccountBalanceSum[]> =>
  fetchWebBalances((endpoint) => request('GET', endpoint), accounts, end, () => loadSessionPreferences(Promise.resolve(accounts)), fetchWebConfig);

/** The user's default currency, which the web's new account form starts with (mdb.js 8548), else BRL. */
export const fetchDefaultCurrency = async (): Promise<number> => (await userCurrency(fetchWebConfig())) ?? DEFAULT_CURRENCY;

/**
 * The currency of a figure no account owns, such as a total: moedaService.moeda, the one every
 * lancamentos read filters by (src/lib/entries-preferences.ts), else the user's default (mdb.js 19065).
 */
export const fetchViewCurrency = async (accounts?: Promise<ReadAccount[]>): Promise<number> =>
  (await loadSessionPreferences(accounts)).moeda ?? fetchDefaultCurrency();
