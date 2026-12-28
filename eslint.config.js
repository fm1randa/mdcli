import eslint from "@eslint/js";
import tseslint from "typescript-eslint";
import local from "./eslint-rules/index.js";
import { OUTSIDE_THE_PAGE, PAGE_SCRIPTS, RAW_WRITER_LEAKS, UNCHECKED_READS, USAGE_SETTINGS_READS } from "./eslint-rules/restricted-syntax.js";

const API_CLIENT = ["src/lib/api.ts", "src/lib/api/**"];

// node:module whole: a named, default or namespace import all reach createRequire.
const NODE_MODULE_FIX =
  "Load a lazy module through requireModule in src/lib/require-module.ts, which narrows it to its type; createRequire elsewhere loads a module the type system cannot see (JAR-031).";
const NODE_MODULE_PATHS = ["node:module", "module"].map((name) => ({ name, allowTypeImports: true, message: NODE_MODULE_FIX }));

const LIB_EXIT_PATTERNS = [{
  regex: "(^|/)utils/action(\\.[jt]s)?$",
  message: "src/lib must not exit or report: return a result or throw an Error (message from t()), and let the command in src/commands call exitWithError or let its action() report it.",
}];

/** Command files whose helpers still ended the process when JAR-038 was filed. Only remove from this list. */
const HELPER_EXIT_BACKLOG = [
  "accounts/form.ts", "budget-write.ts", "card-account.ts", "cards-invoice-write.ts", "connection.ts",
  "entries/create-savings-goal.ts", "entries/create-transfer.ts", "entries/create.ts",
  "entries/entry-fields.ts", "entries/entry-id.ts", "entries/filters.ts", "entries/import/list.ts",
  "entries/import/preferences.ts", "entries/import/run.ts", "entries/import/selection.ts",
  "entries/import/since.ts", "entries/list.ts", "entries/schedule.ts", "entries/series.ts",
  "entries/update-account.ts", "entries/update.ts", "period-options.ts", "regime-option.ts", "sync/run.ts",
].map((file) => `src/commands/${file}`);

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // A disable that no longer suppresses anything is stale: remove it.
    linterOptions: { reportUnusedDisableDirectives: "error" },
  },
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ["eslint.config.js", "eslint-rules/*.js"],
          // The default of 8 counts this config and every rule file; they are
          // small, so the cost of linting them outside a tsconfig is too.
          maximumDefaultProjectFileMatchCount_THIS_WILL_SLOW_DOWN_LINTING: 48,
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Keep files small: split by responsibility instead of growing god files.
      "max-lines": ["error", { max: 300, skipBlankLines: true, skipComments: true }],
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
        },
      ],
    },
  },
  {
    // Typed rules read src/, bin/ and scripts/ with the options `tsc` checks them with:
    // under the root tsconfig.json an indexed read is `T`, not `T | undefined`,
    // and a rule passes code `tsc` refuses (#474). The project service only ever
    // picks the nearest tsconfig.json, so these files name theirs.
    files: ["src/**/*.ts", "bin/**/*.ts", "scripts/**/*.ts"],
    languageOptions: { parserOptions: { projectService: false, project: "./tsconfig.src.json" } },
  },
  // Each ban is its own rule in eslint-rules/ (the "why" lives there), so a
  // block scopes one ban without replacing the others' options.
  { plugins: { local } },
  {
    // Every eslint-disable says why the exception is safe, after "--".
    rules: { "local/disable-directive-description": "error" },
  },
  {
    // Money is formatted and counted in cents in one place, signed by default.
    files: ["src/**/*.ts", "test/**/*.ts", "scripts/**/*.ts"],
    // The typecheck file writes the copy tsc must refuse (#492).
    ignores: ["src/utils/currency.ts", "test/money-text.typecheck.ts"],
    rules: { "local/no-raw-currency": "error", "local/no-raw-cents": "error" },
  },
  {
    // Strings become numbers only through the strict parse helpers. tsc refuses
    // most forms (src/types/loose-number.d.ts); the rule covers what it accepts.
    files: ["src/**/*.ts", "test/**/*.ts", "scripts/**/*.ts"],
    ignores: ["src/utils/parse.ts", "test/loose-number.typecheck.ts"],
    rules: { "local/no-loose-number": "error" },
  },
  {
    // User input payloads match their types instead of being cast.
    files: ["src/**/*.ts", "test/**/*.ts", "scripts/**/*.ts"],
    rules: { "local/no-double-cast": "error" },
  },
  {
    // What JSON.parse, .json() or get(...) returns goes into a reader, an
    // `unknown` binding or an `unknown` return (#362, #390), and a cast is
    // narrowed or declared instead, `as const` aside (#390). A cast with no
    // checked replacement (a brand constructor, the API client's endpoint
    // type) keeps a described eslint-disable. test/ reads its own tools' output.
    files: ["src/**/*.ts", "bin/**/*.ts"],
    rules: {
      "local/no-type-assertion": "error",
      "@typescript-eslint/no-unnecessary-type-assertion": "error",
    },
  },
  {
    // `as T` over a type parameter lets the caller pick the type of an
    // unchecked value, in test/ and scripts/ too, where other casts pass (#525).
    files: ["src/**/*.ts", "bin/**/*.ts", "test/**/*.ts", "scripts/**/*.ts"],
    rules: { "local/no-generic-cast": "error" },
  },
  {
    // A value gets a brand, any `unique symbol` mark, only from the brand's
    // constructor (#277, JAR-047); these modules hold the constructors.
    files: ["src/**/*.ts", "test/**/*.ts", "scripts/**/*.ts"],
    ignores: ["src/lib/entry-id-brands.ts", "src/lib/meu-dinheiro-host.ts", "src/lib/dates.ts", "src/utils/currency.ts"],
    rules: { "local/no-brand-cast": "error" },
  },
  {
    // An `any` reaches a typed slot unchecked, a branded one included
    // (`const id: EntryId = JSON.parse(text)`, #290). test/** reads CLI output
    // through JSON.parse in hundreds of assertions and brands nothing the CLI runs.
    files: ["src/**/*.ts", "bin/**/*.ts", "scripts/**/*.ts"],
    rules: {
      "@typescript-eslint/no-unsafe-argument": "error",
      "@typescript-eslint/no-unsafe-assignment": "error",
      "@typescript-eslint/no-unsafe-call": "error",
      "@typescript-eslint/no-unsafe-member-access": "error",
      "@typescript-eslint/no-unsafe-return": "error",
      "local/no-unchecked-parse": "error",
    },
  },
  {
    // An empty table cell is written by cell() alone.
    files: ["src/**/*.ts", "test/**/*.ts"],
    ignores: ["src/utils/text.ts"],
    rules: { "local/no-raw-dash": "error" },
  },
  {
    // A card's due date is read only in card-invoice.ts (cardDueAnchor, ownDueDate).
    // test/** is exempt in eslint-rules/scope-exemptions.json: fixtures name the field.
    files: ["src/**/*.ts"],
    ignores: ["src/commands/entries/card-invoice.ts"],
    rules: { "local/no-due-anchor-fallback": "error" },
  },
  {
    // "Today" comes from now()/today() in src/lib/dates.ts, which tests pin.
    // The narrower scope is named in eslint-rules/scope-exemptions.json.
    files: ["src/commands/**/*.ts"],
    rules: { "local/no-ambient-clock": "error" },
  },
  {
    // Entry sign logic by type lives only in src/commands/entries/type.ts, and
    // the type of an entry without one only in src/lib/entry-type.ts (#485).
    files: ["src/**/*.ts", "test/**/*.ts"],
    ignores: ["src/commands/entries/type.ts", "src/lib/entry-type.ts"],
    rules: { "local/no-type-sign-ternary": "error" },
  },
  {
    // An account, category or tag reference is resolved only in src/lib/reference.ts (#393).
    files: ["src/**/*.ts"],
    ignores: ["src/lib/reference.ts"],
    rules: { "local/no-registry-name-resolution": "error" },
  },
  {
    // createRequire loads a module the type system cannot see, so only
    // src/lib/require-module.ts holds it, where each lazy module is narrowed
    // to its type (JAR-031). Flat config replaces a rule's options instead of
    // merging them, so the src/lib block below repeats these paths.
    files: ["src/**/*.ts", "bin/**/*.ts"],
    ignores: ["src/lib/require-module.ts"],
    rules: { "no-restricted-imports": ["error", { paths: NODE_MODULE_PATHS }] },
  },
  {
    // src/lib returns a result or throws an Error; only a command in src/commands
    // reports and exits, so the library runs in a test without a subprocess (JAR-016).
    files: ["src/lib/**/*.ts"],
    ignores: ["src/lib/require-module.ts"],
    rules: { "no-restricted-imports": ["error", { paths: NODE_MODULE_PATHS, patterns: LIB_EXIT_PATTERNS }] },
  },
  {
    // The owner of createRequire is still a library module (JAR-016).
    files: ["src/lib/require-module.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: LIB_EXIT_PATTERNS }] },
  },
  {
    // Only a command calls exitWithError or exitAfterFlush; its helpers throw an Error, so they run in a
    // test without a subprocess (JAR-038). Off elsewhere in scope-exemptions.json.
    files: ["src/commands/**/*.ts"],
    ignores: HELPER_EXIT_BACKLOG,
    rules: { "local/no-helper-exit": "error" },
  },
  {
    // --since accepts only the last 90 days: tests pass a date relative to today.
    // src/** is exempt in eslint-rules/scope-exemptions.json: commands read the flag value.
    files: ["test/**/*.ts"],
    ignores: ["test/dates.test.ts"],
    rules: {
      "local/no-literal-since": "error",
      "no-restricted-imports": ["error", {
        paths: [{ name: "../src/lib/dates.js", message: "Tests must not import production date functions; use localDay() from test/helpers.ts instead." }],
      }],
    },
  },
  {
    // A test that compares a literal to itself, or asserts the text of a
    // src/ or bin/ file, cannot fail when the behavior breaks (issue #186).
    // Probes are bun:test files too (#303). A skipped test cannot fail either,
    // and still reads as coverage (JAR-049).
    files: ["test/**/*.ts"],
    rules: { "local/no-tautological-expect": "error", "local/no-inactive-test": "error" },
  },
  {
    // Suite deadlines live in test/timeouts.ts. A literal, or one local bound
    // to a literal, is a second copy (#303).
    files: ["test/**/*.ts"],
    ignores: ["test/timeouts.ts"],
    rules: { "local/no-loose-deadline": "error" },
  },
  {
    // The CLI's own waits (browser login, captcha, stdout flush) live in
    // src/lib/timeouts.ts, so a pause passed as an argument or to setTimeout
    // has a name and one place to tune it (JAR-017).
    files: ["src/**/*.ts"],
    ignores: ["src/lib/timeouts.ts"],
    rules: { "local/no-loose-deadline": ["error", { owner: "src/lib/timeouts.ts", timers: true }] },
  },
  {
    // Short options with = must be preprocessed before commander parses argv (#151).
    // src/** and test/** are exempt in eslint-rules/scope-exemptions.json.
    files: ["bin/cli.ts"],
    rules: { "local/no-short-option-equals": "error" },
  },
  {
    // An Error message reaches the user, so it comes from the i18n catalog
    // (#350). test/** and scripts/** are exempt in scope-exemptions.json.
    files: ["src/**/*.ts", "bin/**/*.ts"],
    rules: { "local/no-raw-error-message": "error" },
  },
  {
    // Only an Error is thrown: `throw 'text'` skips the catalog rule above
    // and loses the stack (#361).
    files: ["src/**/*.ts", "bin/**/*.ts", "scripts/**/*.ts", "test/**/*.ts"],
    rules: { "@typescript-eslint/only-throw-error": "error" },
  },
  {
    // Exit only through exitAfterFlush(), which flushes stdout first.
    files: ["src/**/*.ts", "test/**/*.ts", "bin/**/*.ts"],
    rules: { "local/no-bare-process-exit": "error" },
  },
  {
    // scripts/ spawns git, gh and bun only through scripts/git.ts (#260).
    // The default syncNames is "self", so spawnSync in a gate stays this rule.
    files: ["scripts/**/*.ts"],
    ignores: ["scripts/git.ts"],
    rules: { "local/no-raw-spawn": "error" },
  },
  {
    // test/ spawns only through test/run.ts. Synchronous names stay on
    // no-sync-spawn, so one spawnSync is one local rule (#301, #303).
    files: ["test/**/*.ts"],
    ignores: ["test/run.ts"],
    rules: { "local/no-raw-spawn": ["error", { syncNames: "sync-rule", owner: "test/run.ts (run, spawnIgnored, attachTerminal)" }] },
  },
  {
    // The CLI's own children start only in src/lib/child-process.ts (#486).
    files: ["src/**/*.ts", "bin/**/*.ts"],
    ignores: ["src/lib/child-process.ts"],
    rules: {
      "local/no-raw-spawn": [
        "error",
        { syncNames: "sync-rule", owner: "src/lib/child-process.ts (readProgramStdout, startDetached, runForeground)" },
      ],
    },
  },
  {
    // Sync spawn has one owner. That file may import the three names only from
    // node:child_process. A named import from "bun" captured before the guard
    // still starts the child (Bun 1.4.2, #301). The guard, its probe, and the
    // contract probe name the raw calls on purpose. bin/ is included so a
    // named import in bin/cli.ts cannot skip the rule.
    files: ["src/**/*.ts", "test/**/*.ts", "bin/**/*.ts"],
    ignores: ["test/sync-spawn-guard.ts", "test/probes/sync-spawn.ts", "test/probes/child-process-contract.ts"],
    rules: { "local/no-sync-spawn": "error" },
  },
  {
    // scripts/git.ts also owns --base, the base...head diff and the git calls
    // of the gates' tests (#268). src/** is exempt in scope-exemptions.json.
    files: ["scripts/**/*.ts", "test/**/*.ts"],
    ignores: ["scripts/git.ts"],
    rules: { "local/no-git-copy": "error" },
  },
  {
    // Flag values go through parseValueFlag in scripts/git.ts, never
    // argv[++index], which swallows the next flag as the value (#353).
    files: ["src/**/*.ts", "test/**/*.ts", "scripts/**/*.ts", "bin/**/*.ts"],
    rules: { "local/no-hand-argv": "error" },
  },
  {
    // The Meu Dinheiro host lives only in src/lib/meu-dinheiro-host.ts (#279).
    // Help texts in the i18n catalogs name the site to the user, not a URL the
    // CLI calls. test/** is exempt in eslint-rules/scope-exemptions.json.
    files: ["src/**/*.ts", "scripts/**/*.ts", "bin/**/*.ts"],
    ignores: ["src/lib/meu-dinheiro-host.ts", "src/lib/i18n/catalog/**"],
    rules: { "local/no-host-literal": "error" },
  },
  {
    // The API client owns every write, one named function per endpoint in its
    // resource module (#326, #354), so scripts/write-surface.ts derives the
    // writers from src/lib/api/** alone (#348). The rule resolves each import
    // path before it compares it (#390) and skips the client's own files.
    files: ["src/**/*.ts", "bin/**/*.ts"],
    rules: { "local/no-raw-writer-import": "error" },
  },
  {
    // The body of a transfer or an invoice payment has one builder per request: create, update and
    // import (JAR-051). test/** and scripts/** are exempt in scope-exemptions.json.
    files: ["src/**/*.ts", "bin/**/*.ts"],
    ignores: ["src/commands/entries/create-transfer.ts", "src/commands/entries/update-transfer.ts", "src/commands/entries/import/transfer.ts"],
    rules: { "local/no-raw-transfer-payload": "error" },
  },
  {
    // The usage settings have one reader, src/lib/usage-settings.ts, and one source, the session
    // state the web reads them from (#429). The client block below repeats these selectors,
    // since a later no-restricted-syntax replaces this one for its files.
    files: ["src/**/*.ts", "bin/**/*.ts"],
    ignores: ["src/lib/usage-settings.ts"],
    rules: { "no-restricted-syntax": ["error", ...USAGE_SETTINGS_READS] },
  },
  {
    // Playwright gets only a function imported from the page file, or a script as text (JAR-056).
    // test/** and scripts/** are exempt in scope-exemptions.json.
    files: ["src/**/*.ts", "bin/**/*.ts"],
    rules: { "local/no-raw-page-code": "error" },
  },
  {
    // The code Playwright runs inside the page has its own file, whose `window` is the page's, so
    // no-raw-spawn and no-type-assertion need no exception there (JAR-048).
    files: [PAGE_SCRIPTS],
    rules: { "no-restricted-syntax": ["error", ...USAGE_SETTINGS_READS, OUTSIDE_THE_PAGE] },
  },
  {
    // The import ban above only reads what an import names, so a client module
    // could hand a raw writer back out under its own path (#358). Inside the
    // client, a raw writer is imported under its own name and only called, and a
    // new GET is read as unknown and decoded through a contract (JAR-052).
    files: API_CLIENT,
    ignores: ["src/lib/api/request.ts"],
    rules: { "no-restricted-syntax": ["error", ...RAW_WRITER_LEAKS, UNCHECKED_READS, ...USAGE_SETTINGS_READS] },
  },
  {
    // scripts/mock-http.ts owns the mock's error answers (#276, #286).
    files: ["scripts/mock-*.ts"],
    ignores: ["scripts/mock-http.ts"],
    rules: {
      "no-restricted-syntax": ["error", {
        selector:
          ":matches(:matches(CallExpression[callee.object.name='Response'], NewExpression[callee.name='Response']) Property[key.name='status'] > Literal, CallExpression[callee.name='json'] > Literal.arguments:nth-child(2))[raw=/^4\\d\\d$/]",
        message: "Answer a 4xx through scripts/mock-http.ts (notFound, badRequest, unauthorized), never Response.json or json() with a 4xx status; it owns the error body every route returns.",
      }],
    },
  },
  {
    files: ["src/**/*.ts", "bin/**/*.ts", "scripts/**/*.ts", "test/**/*.ts"],
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/require-await": "error",
      // `.catch(() => null)` hides the errors nobody expected (#489).
      "local/no-swallowed-rejection": "error",
    },
  },
  {
    // A deprecated API is replaced before it is removed, and a switch over a
    // union names every member, so a new member fails here instead of falling
    // through (#439).
    files: ["src/**/*.ts", "bin/**/*.ts", "scripts/**/*.ts", "test/**/*.ts"],
    rules: {
      "@typescript-eslint/no-deprecated": "error",
      "@typescript-eslint/switch-exhaustiveness-check": "error",
    },
  },
  {
    // A non-null `!` hides an undefined the types allow; narrow it instead
    // (#439). In test/** `expect()` narrows nothing: use defined() (#489).
    files: ["src/**/*.ts", "bin/**/*.ts", "scripts/**/*.ts", "test/**/*.ts"],
    rules: { "@typescript-eslint/no-non-null-assertion": "error" },
  },
  {
    // A guard the types call impossible is dead, or the type hides what the API
    // really sends: fix the type in src/types, never the guard (JAR-002, #480).
    files: ["src/**/*.ts", "bin/**/*.ts"],
    rules: { "@typescript-eslint/no-unnecessary-condition": "error" },
  },
  {
    ignores: ["node_modules", "dist"],
  }
);
