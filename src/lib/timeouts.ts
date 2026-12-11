// The one source of the CLI's own waits (JAR-017). local/no-loose-deadline
// refuses a handwritten duration anywhere else in src/, so a pause passed as
// an argument or to setTimeout has a name and one place to tune it.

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
