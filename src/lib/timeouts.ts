// The one source of the CLI's own waits (JAR-017). local/no-loose-deadline
// refuses a handwritten number elsewhere in src/ only where it can see a
// duration: a timer, Bun.sleep, AbortSignal.timeout or waitForTimeout delay,
// a binding, property or parameter named like a timeout or deadline, and a
// clock plus a duration, arithmetic with a number included (JAR-030). A
// duration it cannot see, such as an interval compared against the clock,
// still belongs here by review.

/** How long a browser-login step waits for its selector to show. */
export const SELECTOR_TIMEOUT_MS = 30000;

/** How long the browser login waits for the OTP field, which comes after the password and a possible captcha. */
export const OTP_INPUT_TIMEOUT_MS = 60000;

/** The pause after an OTP submit before the page is read for the invalid-code message. */
export const OTP_RETRY_DELAY_MS = 2000;

/** How often the browser login checks whether the auth headers were captured. */
export const AUTH_POLL_INTERVAL_MS = 500;

/** How long the headless login waits for the auth headers after the OTP. */
export const AUTH_CAPTURE_TIMEOUT_MS = 30000;

/** The pause that lets a reCAPTCHA challenge render before the page is checked for it. */
export const CAPTCHA_SETTLE_DELAY_MS = 2000;

/** The launch deadline of the browser that reads an existing session. */
export const SESSION_BROWSER_LAUNCH_TIMEOUT_MS = 30000;

/** How long the session read waits for the login config or a request with auth headers. */
export const SESSION_SIGNAL_DEADLINE_MS = 10000;

/** How often the session read polls the page for that signal. */
export const SESSION_POLL_INTERVAL_MS = 200;

/** The background self-update check's release request, short so a command never waits on it. */
export const BACKGROUND_UPDATE_TIMEOUT_MS = 1500;

/** The release request of a foreground `mdcli update`. */
export const MANUAL_UPDATE_TIMEOUT_MS = 10_000;

/** The default of `sync run --timeout`, in seconds. */
export const DEFAULT_SYNC_TIMEOUT_SECONDS = 120;

/** How long flushStdout waits for the drain event by default. */
export const STDOUT_FLUSH_TIMEOUT_MS = 5000;

/** How long exitAfterFlush waits for stdout before it exits anyway. */
export const EXIT_FLUSH_TIMEOUT_MS = 3000;

/** Milliseconds in a second, to turn a `--timeout` or `--interval` in seconds into a wait. */
export const MS_PER_SECOND = 1000;

/** How long the request for the frontend's public API key may take. */
export const PUBLIC_API_KEY_TIMEOUT_MS = 10_000;

/** The step of the temp profile removal backoff: attempt n waits n steps. */
export const PROFILE_REMOVE_RETRY_STEP_MS = 250;

/** The web's statusCheckWindow when no sync response carries one, in seconds. */
export const DEFAULT_STATUS_CHECK_WINDOW_SECONDS = 5;

/**
 * How old the last finished Sync of an UPDATING connection is when the CLI says it seems stuck: the
 * day between two automatic Syncs, whose next one starts from an update 24 hours old, plus half a day.
 */
export const STUCK_SYNC_AGE_MS = 36 * 60 * 60 * 1000;

/** How long a background self-update check is skipped after the last one. */
export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
