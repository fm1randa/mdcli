import { t } from '../../../lib/i18n/index.js';
import { PLAN_ACTION_KEYS, SELECTION_ACTIONS } from './document.js';

/** The smallest useful `--plan` file, as `entries import run --help` shows it. */
const PLAN_EXAMPLE = { transactions: [{ id: '1a2b3c4d', action: 'conciliate', entry: 12345 }] };

/** The `--plan` file format for `entries import run --help`, from the same key table the reader checks. */
export function planHelp(): string {
  const width = Math.max(...SELECTION_ACTIONS.map((action) => action.length));
  const rows = SELECTION_ACTIONS.map((action) => {
    const { required, optional } = PLAN_ACTION_KEYS[action];
    const keys = [...required.map((key) => t('importPlanRequiredKey', key)), ...optional].join(', ');
    return `  ${action.padEnd(width)}  ${keys === '' ? '-' : keys}`;
  });
  return t('importPlanNotes', JSON.stringify(PLAN_EXAMPLE), rows.join('\n'));
}
