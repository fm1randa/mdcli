// A test that cannot fail proves nothing (issue #186). The two forms that
// repeated in this repo: a literal compared to itself (#152 wrote
// `expect(true).toBe(true)`) and an assertion over the text of a src/ or bin/
// file (#152 also asserted that "preprocessShortOptions" appeared in
// bin/cli.ts). Assert observable behavior through the CLI instead. The calls are
// found by what they reach, so an alias of expect or readFileSync is one too, and
// a function of the file that borrows the name is not (JAR-069).
import { originOf, variableOf } from "./binding.js";
import { memberName } from "./static-member.js";

const SAME_VALUE_MATCHERS = new Set(["toBe", "toEqual", "toStrictEqual"]);
// What originOf() answers for each; a name nothing in the file declares is read as the real one.
const EXPECT = /^(bun:test\.|globalThis\.)?expect$/;
const READ_FILE = /^((node:)?fs(\/promises)?\.(default\.)?(promises\.)?)?readFile(Sync)?$/;
const BUN_FILE = /^(globalThis\.Bun|Bun|bun|bun\.default)\.file$/;
const JOIN = /^((node:)?path\.(default\.)?)?join$/;
const SOURCE_PATH = /(^|\/)(src|bin)\//;

/** The value of a primitive literal (or `undefined`), else null. */
function literalValue(node) {
  if (node?.type === "Literal") return { value: node.value };
  if (node?.type === "Identifier" && node.name === "undefined") return { value: undefined };
  return null;
}

/** The text of a string literal or of a template literal with no expressions, else null. */
function staticText(node) {
  if (node?.type === "Literal" && typeof node.value === "string") return node.value;
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0) return node.quasis[0].value.cooked;
  return null;
}

function sameLiteral(left, right) {
  const a = literalValue(left);
  const b = literalValue(right);
  return a !== null && b !== null && Object.is(a.value, b.value);
}

/** The path a file read takes, for readFileSync(path), readFile(path) and Bun.file(path).text(), else undefined. */
function readPath(context, node) {
  if (node?.type !== "CallExpression") return undefined;
  const { callee } = node;
  if (READ_FILE.test(originOf(context, callee))) return node.arguments[0];
  if (callee.type !== "MemberExpression" || memberName(callee) !== "text" || callee.object.type !== "CallExpression") return undefined;
  return BUN_FILE.test(originOf(context, callee.object.callee)) ? callee.object.arguments[0] : undefined;
}

/** True for a string literal (or a join() segment) that names a src/ or bin/ file. */
function namesSourceFile(context, node) {
  const text = staticText(node);
  if (text !== null) return SOURCE_PATH.test(text);
  return node?.type === "CallExpression" && JOIN.test(originOf(context, node.callee)) && node.arguments.some((part) => namesSourceFile(context, part));
}

/** The expect() call and matcher name behind expect(...).toBe(...) / expect(...).not.toBe(...). */
function matcherCall(context, node) {
  if (node.callee.type !== "MemberExpression") return null;
  let { object } = node.callee;
  if (object.type === "MemberExpression" && memberName(object) === "not") object = object.object;
  if (object.type !== "CallExpression" || !EXPECT.test(originOf(context, object.callee))) return null;
  return { matcher: memberName(node.callee), expectCall: object };
}

export default {
  meta: {
    type: "problem",
    docs: { description: "Ban a literal compared to itself and assertions over the text of src/ or bin/" },
    messages: {
      sameLiteral: "This compares a literal to itself and can never fail. Assert observable behavior instead.",
      sourceText:
        "This asserts the text of a src/ or bin/ file instead of its behavior. Run the CLI (runCli against the mock) and assert its output.",
    },
    schema: [],
  },
  create(context) {
    /** True for the text of a src/ or bin/ file, or an expression built from it, under any name it is bound to. */
    function referencesSource(node, seen = new Set()) {
      if (!node || seen.has(node)) return false;
      seen.add(node);
      const references = (inner) => referencesSource(inner, seen);
      if (node.type === "Identifier") return holdsSource(variableOf(context, node)?.defs[0]?.node, seen);
      if (node.type === "AwaitExpression") return references(node.argument);
      if (node.type === "TemplateLiteral") return node.expressions.some(references);
      if (node.type === "MemberExpression") return references(node.object);
      if (node.type !== "CallExpression") return false;
      return namesSourceFile(context, readPath(context, node)) || references(node.callee) || node.arguments.some(references);
    }

    /** True for a variable that holds the text itself, or an alias of one that does; what a call makes of it is not the text. */
    function holdsSource(declarator, seen) {
      if (declarator?.type !== "VariableDeclarator" || declarator.id.type !== "Identifier") return false;
      const value = declarator.init?.type === "AwaitExpression" ? declarator.init.argument : declarator.init;
      return value?.type === "Identifier" ? referencesSource(value, seen) : namesSourceFile(context, readPath(context, value));
    }

    return {
      CallExpression(node) {
        const info = matcherCall(context, node);
        if (!info) return;
        const [actual] = info.expectCall.arguments;
        const [expected] = node.arguments;
        if (SAME_VALUE_MATCHERS.has(info.matcher) && sameLiteral(actual, expected)) {
          context.report({ node, messageId: "sameLiteral" });
          return;
        }
        if (referencesSource(actual)) {
          context.report({ node, messageId: "sourceText" });
        }
      },
    };
  },
};
