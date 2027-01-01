import { fetchWebConfig } from '../../../lib/api.js';
import { asRecord } from '../../../lib/payload.js';
import { overwrittenFields, type ExistingEntry } from './candidates.js';
import type { ImportDocument } from './document.js';
import type { Overwrite, OverwrittenRun, RunDocument } from './run-document.js';

/**
 * The user's `conciliacao` preference, read like the web: configuracoesService takes
 * `usuario.config.mdweb` from window.mdconfig (mdb.js 49687-49689), and getConfig fills what was
 * never saved with the defaults (mdb.js 49696-49701, 20900-20903). A session state that cannot be
 * read (src/lib/web-session.ts) rejects, so the run stops before anything is written (#407).
 */
export async function readOverwrite(): Promise<Overwrite> {
  const mdconfig = await fetchWebConfig();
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
 * cost center, project, tags and document number with the statement row's. The value is not one of
 * them: a link changes it with `s` off too (`planConciliate`).
 * Returns the same run, now typed as one whose overwrite was read.
 */
export function applyOverwrite(pending: RunDocument, overwrite: Overwrite, sources: OverwriteSources): OverwrittenRun {
  const run = Object.assign(pending, { overwrite });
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
  return run;
}
