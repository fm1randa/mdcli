// Run by test/eslint-shared.test.ts in a child `bun test --no-isolate`, after
// test/probes/isolate-first.ts, which took the run's only test/setup.ts
// preload: only sharedEslint() gives this file the suite deadline (#379).
import { test } from 'bun:test';
import { sharedEslint } from '../eslint-shared.js';
import { PAST_BUN_DEFAULT_MS } from '../timeouts.js';

sharedEslint();

test('outlives bun\'s 5 s default', async () => {
  await Bun.sleep(PAST_BUN_DEFAULT_MS);
});
