// TEMPORARY experiment for #379, removed before merge: times Chrome launches
// exactly as test/browser-helpers.ts does, with a generous deadline so a slow
// launch is measured instead of cut at 15 s.
import { chromium } from 'playwright';

const runs = Number(process.argv[2] ?? '3');
for (let i = 0; i < runs; i++) {
  const t0 = performance.now();
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    timeout: 120_000,
    args: ['--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=TranslateUI'],
  });
  const launched = performance.now() - t0;
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('about:blank');
  const ready = performance.now() - t0;
  await browser.close();
  console.log(`EXP379 launch#${i + 1} launch_ms=${Math.round(launched)} page_ms=${Math.round(ready)}`);
}
