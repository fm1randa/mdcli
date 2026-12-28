import { describe, expect, mock, test } from 'bun:test';

// auth login --browser waits for the session headers or for the window to
// close (#480). A fake browser drives both; no window opens.
type Listener = (request: unknown) => void;
const onRequest: Listener[] = [];
const onDisconnected: Array<() => void> = [];
let closed = 0;
let afterGoto: () => void = () => undefined;

await mock.module('playwright', () => ({
  chromium: {
    launch: () => Promise.resolve({
      on: (_event: string, listener: () => void) => onDisconnected.push(listener),
      newContext: () => Promise.resolve({
        on: (_event: string, listener: Listener) => onRequest.push(listener),
        newPage: () => Promise.resolve({ goto: () => { afterGoto(); return Promise.resolve(null); } }),
      }),
      close: () => { closed++; return Promise.resolve(); },
    }),
  },
}));
const { captureAuthFromBrowser } = await import('../src/lib/browser-auth.js');
const { API_URL_PATTERN } = await import('../src/lib/meu-dinheiro-host.js');

function send(headers: Record<string, string>): void {
  onRequest.at(-1)?.({ url: () => `https://${API_URL_PATTERN}/v1/visaogeral`, headers: () => headers });
}
const disconnect = (): void => onDisconnected.at(-1)?.();

describe('captureAuthFromBrowser', () => {
  test('returns the first complete session, ignoring pre-login and later traffic and a late close', async () => {
    afterGoto = () => {
      send({ mdapikey: 'K0' });
      send({ authorization: 'Bearer T', mdapikey: 'K', mduid: '42' });
      send({ authorization: 'Bearer T2', mdapikey: 'K2', mduid: '43' });
      disconnect();
    };

    expect(await captureAuthFromBrowser()).toEqual({ apiKey: 'K', uid: '42', token: 'T' });
    expect(closed).toBe(1);
  });

  test('fails when the window closes before the login', async () => {
    afterGoto = () => {
      send({ mdapikey: 'K0' });
      disconnect();
    };

    await expect(captureAuthFromBrowser()).rejects.toThrow(/O navegador foi fechado|Browser was closed/);
  });
});
