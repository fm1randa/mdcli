import { exitWithError } from '../utils/action.js';
import { t } from '../lib/i18n/index.js';
import { fetchWebConfig } from '../lib/api.js';
import { competenceViewEnabled } from '../lib/entries-preferences.js';
import { parseRegime, type Regime } from '../lib/regime.js';

/**
 * The --regime of the web's "Visão de caixa" / "Visão da competência" toggle, on the reports and the
 * budget alike. The web offers accrual only under visaoCompetencia and silently sends cash otherwise
 * (relatoriosDatasource G, mdb.js 44178; the budget's metasOrcamentoV2, mdb.js 43957-43960); the CLI
 * refuses instead (#407). A session state that cannot be read rejects with its own error.
 */
export async function parseRegimeOption(input: string): Promise<Regime> {
  const regime = parseRegime(input);
  if (regime === null) exitWithError(t('errorInvalidRegime', input));
  if (regime === 'accrual' && !(await competenceViewEnabled(fetchWebConfig()))) {
    exitWithError(t('errorAccrualViewOff'));
  }
  return regime;
}
