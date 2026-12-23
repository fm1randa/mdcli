import { t } from '../../lib/i18n/index.js';
import type { Entry } from '../../types/index.js';

/**
 * What to do with the effective date and value(s): fill them in (that is
 * what confirms an entry), keep what the entry already has, or send null.
 */
type EffectiveFields = 'set' | 'keep' | 'clear';

export interface EntryStatusFlags {
  /** -p/--pending (or its hidden alias --scheduled): Confirmado off. */
  pending?: boolean;
  /** --confirmed: Confirmado on, Conciliado off. */
  confirmed?: boolean;
  /** -r/--reconciled (update): Confirmado and Conciliado on. */
  reconciled?: boolean;
  /** --unreconcile (update): Conciliado off on a reconciled entry, Confirmado as the form leaves it. */
  unreconcile?: boolean;
}

export interface EntryStatusChoice {
  confirmado: boolean;
  conciliado: boolean;
  effective: EffectiveFields;
  /** A status flag was passed (on update, the entry's own status otherwise). */
  explicit: boolean;
}

/** One status request. Two flags at once are not a request. */
type StatusRequest =
  | { request: 'default' }
  | { request: 'pending' }
  | { request: 'confirmed' }
  | { request: 'reconciled' }
  | { request: 'unreconcile' };

/**
 * The phase a save is in. Card create is its own phase: Confirmado stays on,
 * Conciliado stays off, and there is no effective date. The other phases are
 * the web form's three toggles (md.js, the entry form's save).
 */
type EntryPhase =
  | { phase: 'reconciled'; explicit: boolean }
  | { phase: 'confirmed'; explicit: boolean }
  | { phase: 'unconfirmed'; effective: 'clear' | 'keep'; explicit: boolean }
  | { phase: 'card-unreconciled'; explicit: boolean };

const REQUEST_FLAGS = ['pending', 'confirmed', 'reconciled', 'unreconcile'] as const;

/** What the status applies to: a new entry, or an existing one, whose own status stands without a flag. */
type StatusContext =
  | { op: 'create'; isCard: boolean }
  | { op: 'update'; isCard: boolean; existing: Pick<Entry, 'status' | 'conciliado'> };

/**
 * The one request the flags name. Two status flags cannot be combined: the
 * first match used to win and drop the others. The refusal names only the
 * flags the command has.
 */
export function statusRequest(flags: EntryStatusFlags, op: StatusContext['op']): StatusRequest {
  const chosen = REQUEST_FLAGS.filter((name) => flags[name] === true);
  if (chosen.length > 1) {
    throw new Error(op === 'create' ? t('errorPendingOrConfirmed') : t('errorOnlyOneStatus'));
  }
  if (chosen[0] === 'pending') return { request: 'pending' };
  if (chosen[0] === 'confirmed') return { request: 'confirmed' };
  if (chosen[0] === 'reconciled') return { request: 'reconciled' };
  if (chosen[0] === 'unreconcile') return { request: 'unreconcile' };
  return { request: 'default' };
}

function explicitRequest(request: StatusRequest): boolean {
  return request.request !== 'default';
}

/** Named transitions from the request and the entry it applies to. */
function transitionEntryPhase(request: StatusRequest, context: StatusContext): EntryPhase {
  const explicit = explicitRequest(request);
  if (context.op === 'create' && context.isCard) return { phase: 'card-unreconciled', explicit };
  switch (request.request) {
    case 'pending':
      return { phase: 'unconfirmed', effective: 'clear', explicit };
    case 'confirmed':
      return { phase: 'confirmed', explicit };
    case 'reconciled':
      return { phase: 'reconciled', explicit };
    case 'unreconcile':
      // Turning Conciliado off leaves Confirmado on, except on a card, where
      // both are the same bit (mdb.js, the form's k()).
      return context.isCard ? { phase: 'unconfirmed', effective: 'clear', explicit } : { phase: 'confirmed', explicit };
    case 'default': {
      if (context.op === 'create') return { phase: 'reconciled', explicit };
      const { existing } = context;
      if (existing.status === 'agendado' || existing.status === 'pendente') {
        return { phase: 'unconfirmed', effective: 'keep', explicit };
      }
      return existing.conciliado === true
        ? { phase: 'reconciled', explicit }
        : { phase: 'confirmed', explicit };
    }
  }
}

/**
 * A purchase moved onto a card has only Conciliado. Confirmado is the same bit:
 * unreconciled is both false, reconciled is both true.
 */
export function cardMoveFlags(conciliado: boolean): { confirmado: boolean; conciliado: boolean } {
  const on = conciliado === true;
  return { confirmado: on, conciliado: on };
}

/** The wire fields for a phase. Unconfirmed is never reconciled, and never sets an effective date. */
function choiceForPhase(phase: EntryPhase): EntryStatusChoice {
  switch (phase.phase) {
    case 'reconciled':
      return { confirmado: true, conciliado: true, effective: 'set', explicit: phase.explicit };
    case 'confirmed':
      return { confirmado: true, conciliado: false, effective: 'set', explicit: phase.explicit };
    case 'unconfirmed':
      return { confirmado: false, conciliado: false, effective: phase.effective, explicit: phase.explicit };
    case 'card-unreconciled':
      return { confirmado: true, conciliado: false, effective: 'clear', explicit: phase.explicit };
  }
}

/**
 * The status an entry is saved with, for create and update alike. The web
 * app's two toggles give three states (md.js, the entry form's save):
 * Confirmado off sends no effective date or value, and the API then labels
 * the entry pendente up to today and agendado after it; Confirmado on adds
 * them; Conciliado on top reconciles it (#79).
 *
 * - create: reconciles by default. A card purchase keeps
 *   Confirmado on, is never reconciled and has no effective date: -p and
 *   --confirmed do not apply to it.
 * - update: without a flag the entry keeps its status, and an
 *   unconfirmed one (pendente/agendado) keeps its empty effective fields.
 *   `isCard` only changes what --unreconcile means.
 */
export function buildEntryStatus(flags: EntryStatusFlags, context: StatusContext): EntryStatusChoice {
  return choiceForPhase(transitionEntryPhase(statusRequest(flags, context.op), context));
}
