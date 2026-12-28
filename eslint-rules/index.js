// Local ESLint plugin: one named rule per ban, so each keeps its own
// files/ignores (no-restricted-syntax blocks replaced each other's options).
import noAmbientClock from "./no-ambient-clock.js";
import noBareProcessExit from "./no-bare-process-exit.js";
import noBrandCast from "./no-brand-cast.js";
import disableDirectiveDescription from "./disable-directive-description.js";
import noRegistryNameResolution from "./no-registry-name-resolution.js";
import noTypeSignTernary from "./no-type-sign-ternary.js";
import noDoubleCast from "./no-double-cast.js";
import noDueAnchorFallback from "./no-due-anchor-fallback.js";
import noGenericCast from "./no-generic-cast.js";
import noGitCopy from "./no-git-copy.js";
import noHandArgv from "./no-hand-argv.js";
import noHelperExit from "./no-helper-exit.js";
import noHostLiteral from "./no-host-literal.js";
import noInactiveTest from "./no-inactive-test.js";
import noLiteralSince from "./no-literal-since.js";
import noLooseDeadline from "./no-loose-deadline.js";
import noLooseNumber from "./no-loose-number.js";
import noRawDash from "./no-raw-dash.js";
import noRawErrorMessage from "./no-raw-error-message.js";
import noRawPageCode from "./no-raw-page-code.js";
import noRawSpawn from "./no-raw-spawn.js";
import noRawTransferPayload from "./no-raw-transfer-payload.js";
import noRawWriterImport from "./no-raw-writer-import.js";
import noRawCents from "./no-raw-cents.js";
import noRawCurrency from "./no-raw-currency.js";
import noShortOptionEquals from "./no-short-option-equals.js";
import noSwallowedRejection from "./no-swallowed-rejection.js";
import noSyncSpawn from "./no-sync-spawn.js";
import noTautologicalExpect from "./no-tautological-expect.js";
import noTypeAssertion from "./no-type-assertion.js";
import noUncheckedParse from "./no-unchecked-parse.js";

export default {
  meta: { name: "local" },
  rules: {
    "no-ambient-clock": noAmbientClock,
    "no-bare-process-exit": noBareProcessExit,
    "no-brand-cast": noBrandCast,
    "disable-directive-description": disableDirectiveDescription,
    "no-registry-name-resolution": noRegistryNameResolution,
    "no-type-sign-ternary": noTypeSignTernary,
    "no-double-cast": noDoubleCast,
    "no-due-anchor-fallback": noDueAnchorFallback,
    "no-generic-cast": noGenericCast,
    "no-git-copy": noGitCopy,
    "no-hand-argv": noHandArgv,
    "no-helper-exit": noHelperExit,
    "no-host-literal": noHostLiteral,
    "no-inactive-test": noInactiveTest,
    "no-literal-since": noLiteralSince,
    "no-loose-deadline": noLooseDeadline,
    "no-loose-number": noLooseNumber,
    "no-raw-cents": noRawCents,
    "no-raw-currency": noRawCurrency,
    "no-raw-dash": noRawDash,
    "no-raw-error-message": noRawErrorMessage,
    "no-raw-page-code": noRawPageCode,
    "no-raw-spawn": noRawSpawn,
    "no-raw-transfer-payload": noRawTransferPayload,
    "no-raw-writer-import": noRawWriterImport,
    "no-short-option-equals": noShortOptionEquals,
    "no-swallowed-rejection": noSwallowedRejection,
    "no-sync-spawn": noSyncSpawn,
    "no-tautological-expect": noTautologicalExpect,
    "no-type-assertion": noTypeAssertion,
    "no-unchecked-parse": noUncheckedParse,
  },
};
