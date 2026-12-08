// Run by test/eslint-shared.test.ts in a child `bun test --no-isolate`, after
// test/probes/eslint-shared-dirty.ts: the first file's afterAll restored what it changed.
import { expect, test } from 'bun:test';
import { pendingRestores, sharedEslint } from '../eslint-shared.js';

sharedEslint();

test('starts with nothing left to restore', () => {
  expect(pendingRestores()).toEqual([]);
});
