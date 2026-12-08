// Run by test/eslint-shared.test.ts in a child `bun test --no-isolate`, before
// test/probes/eslint-shared-clean.ts: lints a text over a path that differs from
// the disk and leaves it for the afterAll sharedEslint() registers. The path
// matches no lint config, so the child builds no typed program and stays fast.
import { expect, test } from 'bun:test';
import { pendingRestores, sharedEslint } from '../eslint-shared.js';

const eslint = sharedEslint();

test('leaves a changed path for the afterAll to restore', async () => {
  await eslint.lintText('changed\n', { filePath: 'test/probes/eslint-shared-scratch.txt' });
  expect(pendingRestores()).toHaveLength(1);
});
