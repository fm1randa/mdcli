import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test, type Mock } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type BrowserContext } from 'playwright';
import { captureAuthHeadless } from '../src/lib/browser-auth.js';
import { closeTestBrowser, launchTestBrowser } from './browser-helpers.js';

// auth login --1password in a real Chrome against a local copy of the two
// forms' structure (#489). Every request is answered here, so none leaves the
// machine, and `op` is a fake on the PATH that prints the next code of `codes`.
const HIDDEN_DUPLICATE = '<mdw-input-container style="display:none"><input data-name="hidden"></mdw-input-container>';
const input = (name: string): string => `<mdw-input-container><input data-name="${name}"></mdw-input-container>`;
const checkbox = (name: string): string =>
  `<mdw-input-container-checkbox onclick="ticked.push('${name}')">${name}</mdw-input-container-checkbox>`;

/**
 * `twice` names the input the page shows two of. The refusal text is split in the
 * script because the login searches the whole page content for it.
 */
function loginPage(twice: string | undefined, validCode: string): string {
  const field = (name: string): string => (name === twice ? input(name) + input(name) : input(name));
  const login =
    `<div><form onsubmit="return false">${field('login')}${HIDDEN_DUPLICATE}` +
    `<div>${field('password')}</div>${checkbox('keep')}<button onclick="submitLogin()">Entrar</button></form></div>`;
  const otp =
    `<form onsubmit="return false"><div>${field('otp')}${checkbox('trust')}` +
    '<div class="input-container"><button onclick="submitOtp()">Continuar</button></div></div></form><p></p>';
  return `<!doctype html><meta charset="utf-8"><div id="container"><div id="step">${login}</div></div><script>
    const ticked = [];
    const value = (name) => document.querySelector('[data-name=' + name + ']').value;
    const report = (body, headers) => fetch('/api/v1/teste', { method: 'POST', headers, body: JSON.stringify(body) });
    function submitLogin() {
      report({ login: value('login'), password: value('password'), ticked });
      document.getElementById('step').innerHTML = ${JSON.stringify(otp)};
    }
    function submitOtp() {
      const valid = value('otp') === '${validCode}';
      document.querySelector('p').textContent = valid ? '' : 'Código MFA ' + 'inválido';
      report({ otp: value('otp'), ticked }, valid ? { Authorization: 'Bearer T', mdApiKey: 'K', mdUid: '42' } : {});
    }
  </script>`;
}

let browser: Browser;
let closeSpy: Mock<Browser['close']>;
let opDir: string;
let html: string;
let submitted: unknown[];
const originalPath = process.env.PATH;

/** The codes `op` prints, one per call. */
function setCodes(...codes: string[]): void {
  writeFileSync(join(opDir, 'codes'), codes.map((code) => `${code}\n`).join(''));
}

beforeAll(async () => {
  browser = await launchTestBrowser();
  opDir = mkdtempSync(join(tmpdir(), 'mdcli-login-form-'));
  writeFileSync(
    join(opDir, 'op'),
    `#!/bin/sh
code=$(head -n 1 "${opDir}/codes")
tail -n +2 "${opDir}/codes" > "${opDir}/rest" && mv "${opDir}/rest" "${opDir}/codes"
echo '[{"label":"username","value":"pessoa@example.com"},{"label":"password","value":"senha-teste"},{"label":"otp","totp":"'"$code"'"}]'
`,
    { mode: 0o755 }
  );
  process.env.PATH = `${opDir}:${originalPath}`;

  // The login launches and closes its own browser: lend it the test's Chrome,
  // where a close ends only the login's context.
  let context: BrowserContext | undefined;
  const newContext = browser.newContext.bind(browser);
  spyOn(browser, 'newContext').mockImplementation(async () => {
    context = await newContext();
    await context.route('**/*', (route) => {
      const request = route.request();
      if (!request.url().includes('/api/')) return route.fulfill({ contentType: 'text/html', body: html });
      submitted.push(request.postDataJSON());
      return route.fulfill({ json: {} });
    });
    return context;
  });
  closeSpy = spyOn(browser, 'close').mockImplementation(async () => context?.close());
  spyOn(chromium, 'launch').mockResolvedValue(browser);
});

afterAll(async () => {
  process.env.PATH = originalPath;
  rmSync(opDir, { recursive: true, force: true });
  closeSpy.mockRestore();
  await closeTestBrowser(browser);
});

beforeEach(() => {
  submitted = [];
});

const LOGIN = { login: 'pessoa@example.com', password: 'senha-teste', ticked: ['keep'] };

describe('captureAuthHeadless', () => {
  test('fills the login and the OTP, ticks both checkboxes and returns the session', async () => {
    html = loginPage(undefined, '111111');
    setCodes('111111');

    expect(await captureAuthHeadless('Item Teste')).toEqual({ apiKey: 'K', uid: '42', token: 'T' });
    expect(submitted).toEqual([LOGIN, { otp: '111111', ticked: ['keep', 'trust'] }]);
  });

  test('replaces a refused OTP with a fresh one', async () => {
    html = loginPage(undefined, '222222');
    setCodes('111111', '222222');

    expect(await captureAuthHeadless('Item Teste')).toEqual({ apiKey: 'K', uid: '42', token: 'T' });
    expect(submitted.slice(1)).toEqual([
      { otp: '111111', ticked: ['keep', 'trust'] },
      { otp: '222222', ticked: ['keep', 'trust'] },
    ]);
  });

  test('gives up after the third refused OTP', async () => {
    html = loginPage(undefined, 'none');
    setCodes('111111', '222222', '333333');

    await expectFailure(/A validação do OTP falhou/);
    expect(submitted.slice(1).map((body) => (body as { otp: string }).otp)).toEqual(['111111', '222222', '333333']);
  });

  for (const [twice, sent] of [['login', []], ['password', []], ['otp', [LOGIN]]] as const) {
    test(`refuses a page with two visible ${twice} inputs instead of filling the first`, async () => {
      html = loginPage(twice, '111111');
      setCodes('111111');

      await expectFailure(/strict mode violation.* resolved to 2 elements/);
      expect(submitted).toEqual([...sent]);
    });
  }
});

async function expectFailure(message: RegExp): Promise<void> {
  const outcome = await captureAuthHeadless('Item Teste').then(() => 'no error', (error: unknown) => String(error));
  expect(outcome).toMatch(message);
}
