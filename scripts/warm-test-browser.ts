import { warmTestBrowser } from '../test/browser-helpers.js';

// First step of `bun run test:browser` (#379). On a fresh CI runner the first
// Chrome launch reads the install from a cold disk and overran the 15 s launch
// deadline of whichever browser test ran first. Paying that once here keeps
// every test launch warm. A failed warm-up only warns: the tests that follow
// launch again and report the failure with their own deadline.
try {
  const ms = await warmTestBrowser();
  console.log(`browser warm-up: Chrome launched and closed in ${Math.round(ms)} ms`);
} catch (error) {
  console.warn(`browser warm-up failed, the browser tests will report it: ${error instanceof Error ? error.message : String(error)}`);
}
