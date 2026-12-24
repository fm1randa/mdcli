// Playwright has no exported error class for these two (only TimeoutError), so
// the message is the only signal. "Target page, context or browser has been
// closed" is what it now prints for "Target closed".
const PAGE_GONE = /Execution context was destroyed|Target closed|Target page, context or browser has been closed/;

/**
 * Runs one read of a page the SPA may navigate (login -> dashboard) or close
 * under it. That read answers null, which means "not there"; any other failure is
 * thrown, so a broken page does not look like a logged-out one (#489).
 */
export async function readUnlessGone<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof Error && PAGE_GONE.test(error.message)) return null;
    throw error;
  }
}
