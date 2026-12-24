import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { closeTestBrowser, launchTestBrowser } from './browser-helpers.js';

// auth login --session reads the page three times: 1. polls for loginconfig,
// 2. reads it, 3. looks for the uid in localStorage. A real Chrome gives the
// errors of a page that goes away mid-read; every request is answered here.
const home = mkdtempSync(join(tmpdir(), 'mdcli-session-read-'));
const originalHome = process.env.HOME;
// The profile paths are built from the home directory when the module loads.
process.env.HOME = home;
for (const profile of ['.config/google-chrome', 'Library/Application Support/Google/Chrome']) {
  mkdirSync(join(home, profile), { recursive: true });
}
const { extractSessionFromBrowser } = await import('../src/lib/browser-session/index.js');

type Interruption = 'page error' | 'navigation' | 'close';

let browser: Browser;

beforeAll(async () => {
  browser = await launchTestBrowser();
});

afterAll(async () => {
  process.env.HOME = originalHome;
  rmSync(home, { recursive: true, force: true });
  await closeTestBrowser(browser);
});

const INTERRUPT: Record<Interruption, (page: Page) => Promise<unknown>> = {
  'page error': (page) => page.evaluate(() => { throw new Error('leitura quebrada'); }),
  navigation: async (page) => {
    const read = page.evaluate(() => new Promise(() => undefined));
    const [result] = await Promise.allSettled([read, page.reload()]);
    return settled(result);
  },
  close: async (page) => {
    const read = page.evaluate(() => new Promise(() => undefined));
    const [result] = await Promise.allSettled([read, page.close()]);
    return settled(result);
  },
};

function settled(result: PromiseSettledResult<unknown>): unknown {
  if (result.status === 'rejected') throw result.reason;
  return result.value;
}

/** Extracts a session from a page whose read number `at` (1 to 3) is interrupted by `how`. */
async function extract(at: number, how: Interruption, uid: number | null): Promise<unknown> {
  const context = await browser.newContext();
  await context.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<script>window.loginconfig = { mdApiKey: 'K', mdauthtoken: 'T', uid: ${uid} }</script>`,
    })
  );
  const page = await context.newPage();
  const evaluate = page.evaluate.bind(page);
  let reads = 0;
  spyOn(page, 'evaluate').mockImplementation(((...args: Parameters<typeof evaluate>) => {
    reads++;
    if (reads !== at) return evaluate(...args);
    page.evaluate = evaluate;
    return INTERRUPT[how](page);
  }) as typeof page.evaluate);
  const launch = spyOn(chromium, 'launchPersistentContext').mockResolvedValue(context);
  try {
    return await extractSessionFromBrowser().catch((error: unknown) => String(error));
  } finally {
    launch.mockRestore();
    await context.close();
  }
}

describe('extractSessionFromBrowser', () => {
  for (const at of [1, 2, 3]) {
    test(`reports an error of the page in read ${at} instead of a logged-out session`, async () => {
      expect(await extract(at, 'page error', null)).toMatch(/leitura quebrada/);
    });
  }

  test('polls again when the page navigates during the read', async () => {
    expect(await extract(1, 'navigation', 42)).toEqual({ apiKey: 'K', uid: '42', token: 'T' });
  });

  for (const how of ['navigation', 'close'] as const) {
    test(`goes on without the uid when the last read ends in a ${how}`, async () => {
      expect(await extract(3, how, null)).toMatch(/Não foi possível determinar o ID do usuário/);
    });
  }
});
