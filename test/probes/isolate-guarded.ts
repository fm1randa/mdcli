// Run by test/isolate-guard.test.ts in a child `bun test`, after
// test/probes/isolate-first.ts: asks, as launchTestBrowser does, whether
// test/setup.ts ran for this file.
import { test } from 'bun:test';
import { requireOwnPreload } from '../isolate-guard.js';

test('has its own preload', () => {
  requireOwnPreload();
});
