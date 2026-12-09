import { request } from './request.js';

/**
 * Whether `password` is the account's password: the check the web runs before it deletes a
 * cadastro while "Senha para exclusão de cadastros" is on (POST /usuarios/validarSenha { senha },
 * mdb.js 10392-10398); the web deletes only when the answer is truthy. The body stays `unknown`.
 */
export async function validatePassword(password: string): Promise<unknown> {
  return request<unknown>('POST', '/v1/usuarios/validarSenha', { senha: password });
}
