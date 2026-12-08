import { request } from './request.js';

/**
 * The web's "Configurações de utilização" (/configuracoes), read only. The web saves them with
 * PUT /usuarios/configuracoes { config } (mdb.js 60050-60062) and reads the same object as
 * usuario.conta.config; GET answers that object itself. The body stays `unknown`:
 * src/lib/usage-settings.ts narrows it.
 */
export async function fetchUsageSettings(): Promise<unknown> {
  return request<unknown>('GET', '/v1/usuarios/configuracoes');
}
