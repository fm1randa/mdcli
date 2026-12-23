// An Error the CLI builds reaches the user as its message, so its text comes
// from the i18n catalogs like every other line the CLI prints. English text
// written in place kept coming back (#326, #327, #346, #350), and a list of the
// bad forms let the next form through (a ternary, `.join()`, `String()`,
// `globalThis.Error`, #361). So the rule names what is accepted instead: the
// message of `Error(...)` or `new Error(...)`, read from `Error` or from a
// global object (`globalThis.Error`, `global["Error"]`), is a `t(...)` call, a
// name holding a message built elsewhere, or a ternary between two of those. An
// absent message or `undefined` fails too: the CLI would print an empty line
// (#474). One text cannot come from the catalogs, the one that reports a
// catalog that did not load, so FIXED_TEXT names it. A thrown string is `@typescript-eslint/only-throw-error`'s job.
import { memberName } from "./static-member.js";

const GLOBALS = new Set(["globalThis", "global", "self", "window"]);

/** The one fixed text, in both languages, and the only file that may use it. */
const FIXED_TEXT = { file: "src/lib/require-module.ts", builder: "brokenInstallText" };

function isErrorConstructor(callee) {
  if (callee.type === "Identifier") return callee.name === "Error";
  return (
    callee.type === "MemberExpression" &&
    callee.object.type === "Identifier" &&
    GLOBALS.has(callee.object.name) &&
    memberName(callee) === "Error"
  );
}

function isAcceptedMessage(node, builders) {
  if (!node) return false;
  if (node.type === "Identifier") return node.name !== "undefined";
  if (node.type === "ConditionalExpression") return isAcceptedMessage(node.consequent, builders) && isAcceptedMessage(node.alternate, builders);
  return node.type === "CallExpression" && node.callee.type === "Identifier" && builders.has(node.callee.name);
}

export default {
  meta: {
    type: "problem",
    docs: { description: "Build Error messages from the i18n catalog, never from text written in place" },
    messages: {
      rawMessage:
        "Error message absent or not taken from the catalog. Write `new Error(t('errorKey', ...args))` and add errorKey to both catalogs (src/lib/i18n/catalog/pt-BR and en); a ternary chooses between two t() calls, and a list is joined inside the t() arguments. When the throw cannot happen, remove it by narrowing the type (e.g. a constructor that cannot return null), not with a guard.",
    },
    schema: [],
  },
  create(context) {
    const ownsFixedText = context.filename.replaceAll("\\", "/").endsWith(`/${FIXED_TEXT.file}`);
    const builders = new Set(ownsFixedText ? ["t", FIXED_TEXT.builder] : ["t"]);
    function check(node) {
      if (!isErrorConstructor(node.callee)) return;
      if (!isAcceptedMessage(node.arguments[0], builders)) context.report({ node, messageId: "rawMessage" });
    }
    return { NewExpression: check, CallExpression: check };
  },
};
