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

/**
 * Whether `password` is the account's password: the check the web runs before it deletes a
 * cadastro while "Senha para exclusão de cadastros" is on (POST /usuarios/validarSenha { senha },
 * mdb.js 10392-10398); the web deletes only when the answer is truthy. The body stays `unknown`.
 */
export async function validatePassword(password: string): Promise<unknown> {
  return request<unknown>('POST', '/v1/usuarios/validarSenha', { senha: password });
}
