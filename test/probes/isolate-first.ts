// Run by test/isolate-guard.test.ts in a child `bun test`, before
// test/probes/isolate-guarded.ts: without --isolate, test/setup.ts runs only
// for this file.
import { test } from 'bun:test';

test('runs first', () => undefined);
