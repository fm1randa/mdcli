import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { hasLoginConfig, readLoginConfig, readRememberedUid, trapLoginConfig } from '../src/lib/browser-session/page-scripts.js';

// The functions Playwright sends to the page, run here over a stand-in window and
// localStorage; test/browser-session-read.test.ts runs them in a real Chrome.
declare global {
  var window: Record<string, unknown> | undefined;
}
const original = globalThis.localStorage;
let fakeWindow: Record<string, unknown>;

beforeEach(() => {
  fakeWindow = {};
  globalThis.window = fakeWindow;
});

afterEach(() => {
  globalThis.window = undefined;
  globalThis.localStorage = original;
});

function remember(users: string | null): void {
  const getItem = (key: string): string | null => (key === 'meudinheiro::rememberedUsers' ? users : null);
  globalThis.localStorage = { getItem } as Storage;
}

describe('the loginconfig read', () => {
  test('is absent until the app sets it', () => {
    trapLoginConfig();
    expect(hasLoginConfig()).toBe(false);
    expect(readLoginConfig()).toBeNull();
  });

  test('keeps the first config after the app replaces it', () => {
    trapLoginConfig();
    fakeWindow.loginconfig = { mdApiKey: 'K', mdauthtoken: 'T', uid: 42, extra: 1 };
    expect(fakeWindow.loginconfig).toEqual({ mdApiKey: 'K', mdauthtoken: 'T', uid: 42, extra: 1 });
    fakeWindow.loginconfig = undefined;
    expect(hasLoginConfig()).toBe(true);
    expect(readLoginConfig()).toEqual({ mdApiKey: 'K', mdauthtoken: 'T', uid: 42 });
  });

  test('reads a config set before the trap was installed', () => {
    fakeWindow.loginconfig = { mdApiKey: 'K' };
    expect(hasLoginConfig()).toBe(true);
    expect(readLoginConfig()?.mdApiKey).toBe('K');
  });
});

describe('the remembered user', () => {
  test('is the id of the first one, as text', () => {
    remember('[{"id":7},{"id":8}]');
    expect(readRememberedUid()).toBe('7');
  });

  for (const users of [null, '', '[]', '{"id":7}', '[null]', '["7"]', '[{"name":"x"}]', '[{"id":0}]', 'not json']) {
    test(`is null for ${JSON.stringify(users)}`, () => {
      remember(users);
      expect(readRememberedUid()).toBeNull();
    });
  }
});
