import { fetchWebConfig } from '../../../lib/api.js';
import { asRecord } from '../../../lib/payload.js';
import { overwrittenFields, type ExistingEntry } from './candidates.js';
import type { ImportDocument } from './document.js';
import type { Overwrite, RunDocument } from './run-document.js';

/** The web default (`getConfig("conciliacao", {o: "d", s: false, sd: false})`), used when the preference cannot be read. */
const DEFAULT_OVERWRITE: Overwrite = { value: false, description: false, valueSource: 'default', descriptionSource: 'default' };

/**
 * The user's `conciliacao` preference, read like the web: configuracoesService takes
 * `usuario.config.mdweb` from window.mdconfig (mdb.js 49687-49689), and getConfig fills what was
 * never saved with the defaults (mdb.js 49696-49701, 20900-20903). Without the config
 * (src/lib/web-session.ts: a failed request or a state that is not the logged-in app) it is the web default.
 */
export async function readOverwrite(): Promise<Overwrite> {
  const mdconfig = await fetchWebConfig();
  if (mdconfig === null) return DEFAULT_OVERWRITE;
  const mdweb = asRecord(asRecord(asRecord(mdconfig.usuario)?.config)?.mdweb);
  const saved = asRecord(mdweb?.conciliacao) ?? {};
  return { value: saved.s === true, description: saved.sd === true, valueSource: 'preferences', descriptionSource: 'preferences' };
}

/** Which flag turns each toggle on for this run. Undefined means "follow the saved preference". */
export interface OverwriteFlags {
  overwrite?: boolean;
  fillDescription?: boolean;
}

/** The effective overwrite for a run: each flag overrides the saved preference for its own toggle only. */
export function resolveOverwrite(preference: Overwrite, flags: OverwriteFlags): Overwrite {
  return {
    value: flags.overwrite ?? preference.value,
    description: flags.fillDescription ?? preference.description,
    valueSource: flags.overwrite === undefined ? preference.valueSource : 'flag',
    descriptionSource: flags.fillDescription === undefined ? preference.descriptionSource : 'flag',
  };
}

/** What `applyOverwrite` reads besides the run: the statement rows and the Entries it may link. */
export interface OverwriteSources {
  document: ImportDocument;
  /** The raw statement rows, row for row with `document.transactions`: what commit.ts sends. */
  statementRows: readonly unknown[];
  existing: ReadonlyMap<number, ExistingEntry>;
}

/**
 * Sets the preference on the run and what it does to each linked Entry, as the web's confirmation
 * dialog describes it for a bank import (partials/importacao__v2-importacao-confirmar.html, line 1;
 * `tipoArquivo` is not "ofx", mdb.js 21369): `sd` fills only an Entry without a description with the
 * bank transaction's; `s` updates the Entries that are not reconciled, replacing contact, category,
 * cost center, project, tags and document number with the statement row's, never the value.
 */
export function applyOverwrite(run: RunDocument, overwrite: Overwrite, sources: OverwriteSources): void {
  run.overwrite = overwrite;
  const { document } = sources;
  for (const item of run.conciliated) {
    // A group (`agrupar`) carries each Entry's own fields; the server's overwrite of it is not previewed.
    const { link } = item;
    if (link.kind === 'group') continue;
    const index = document.transactions.findIndex((transaction) => transaction.integrationId === item.integrationId);
    if (overwrite.description && (item.before.description === null || item.before.description === '')) {
      item.after.description = document.transactions[index]?.description ?? item.before.description;
    }
    if (!overwrite.value) continue;
    const entry = sources.existing.get(link.entryId);
    const before = entry?.fields ?? overwrittenFields(null);
    link.wasReconciled = entry?.reconciled === true;
    Object.assign(item.before, before);
    Object.assign(item.after, link.wasReconciled ? before : overwrittenFields(asRecord(sources.statementRows[index]), before));
  }
}
