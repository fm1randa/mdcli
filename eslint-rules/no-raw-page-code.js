// Playwright sends a function given to page.evaluate(...) to the web page as text, where the rules and
// globals of the CLI do not apply, so that code lives in src/lib/browser-session/page-scripts.ts
// (JAR-048). The ban used to list the inline forms it saw, so a function bound in the same file and
// `page["evaluate"](...)` passed (JAR-056). The rule names what is accepted instead: a function
// imported from the page file, or a script given as text (src/lib/captcha.ts). A runner is only called
// in place, never read as a value (`page.evaluate.call(...)`, `Reflect.apply(page.evaluate, ...)`), and
// a script holds no function turned into text (`${read.toString()}`), its bindings included (JAR-061).
// A name in a script is a const of the same file, whose value the rule reads: a parameter, a let or an
// import may bring a function already turned into text (JAR-066).
import ts from "typescript";
import { importedAs, variableOf } from "./binding.js";
import { PAGE_SCRIPTS } from "./restricted-syntax.js";
import { keyName, memberName } from "./static-member.js";

/** What Playwright runs inside the page, and which argument of each is the code (JAR-067). */
const PAGE_RUNNERS = new Map([
  ["evaluate", 0],
  ["evaluateHandle", 0],
  ["evaluateAll", 0],
  ["addInitScript", 0],
  ["waitForFunction", 0],
  ["addScriptTag", 0],
  ["$eval", 1],
  ["$$eval", 1],
]);
const PAGE_MODULE = PAGE_SCRIPTS.replace(/\.ts$/, "");

/** Whether the argument is an identifier that a named import binds to the page file. */
const isPageFunction = (context, node) => node.type === "Identifier" && importedAs(context, node)?.module === PAGE_MODULE;

/** The type of a node, or undefined without type information, when nothing is known to be text. */
function typeOf(context, node) {
  const services = context.sourceCode.parserServices;
  if (!services?.program) return undefined;
  return services.program.getTypeChecker().getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(node));
}

const isText = (type) => type !== undefined && (type.flags & ts.TypeFlags.StringLike) !== 0;
const isFunction = (type) => (type.isUnion() ? type.types.some(isFunction) : type.getCallSignatures().length > 0);

/** The code a runner's call gives to the page; a spread up to its place hides it, so the spread answers for it. */
function codeOf(runner, args) {
  const index = PAGE_RUNNERS.get(runner);
  const code = args.slice(0, index).find((arg) => arg.type === "SpreadElement") ?? args[index];
  if (runner !== "addScriptTag" || code?.type !== "ObjectExpression" || code.properties.length !== 1) return code;
  // { content: script } is a script given as text; a url or a path runs code this rule cannot see.
  const [property] = code.properties;
  return property.type === "Property" && keyName(property.key, property.computed) === "content" ? property.value : code;
}

/** What this file assigns to a const, a destructured one included; undefined for any other name. */
function constValues(context, identifier) {
  const variable = variableOf(context, identifier);
  if (variable?.defs[0]?.parent?.kind !== "const") return undefined;
  const values = variable.references.flatMap(({ writeExpr }) => writeExpr ?? []);
  return values.length > 0 ? values : undefined;
}

/** Whether a call only works with this object (`page.url()`, `read(page)`): not text, a list of texts or a function, and not a const, whose value is read. */
function isCollaborator(context, node) {
  let root = node;
  while (root.type === "MemberExpression") root = root.object;
  if (root.type !== "ThisExpression" && (root.type !== "Identifier" || constValues(context, root))) return false;
  const declared = typeOf(context, node);
  if (!declared) return false;
  const checker = context.sourceCode.parserServices.program.getTypeChecker();
  // The type of `this` is a parameter that the class constrains.
  const type = checker.getBaseConstraintOfType(declared) ?? declared;
  return (type.flags & ts.TypeFlags.Object) !== 0 && !isFunction(type) && !checker.isArrayLikeType(type);
}

/** Whether the expression that builds a script may carry a function as text: one is a value in it, or a name in it is not a const this file writes. */
function mayHoldFunction(context, node, seen = new Set()) {
  if (seen.has(node)) return false;
  seen.add(node);
  const holds = (inner) => mayHoldFunction(context, inner, seen);
  // What a call runs is not a value of the script: `script(token)`, `text.trim()`.
  if (node.type === "CallExpression" || node.type === "NewExpression") {
    const receiver = node.callee.type === "MemberExpression" ? [node.callee.object] : [];
    return [...node.arguments, ...receiver].some((operand) => !isCollaborator(context, operand) && holds(operand));
  }
  if (node.type.startsWith("TS") && node.expression) return holds(node.expression);
  if (isFunction(typeOf(context, node))) return true;
  if (node.type === "ThisExpression") return true;
  if (node.type === "Identifier") return constValues(context, node)?.some(holds) ?? true;
  return context.sourceCode.visitorKeys[node.type]
    .filter((key) => (key !== "property" && key !== "key") || node.computed)
    .some((key) => [node[key]].flat().some((child) => child && holds(child)));
}

export default {
  meta: {
    type: "problem",
    docs: { description: "Run inside the web page only a function imported from the page file, or a script given as text" },
    messages: {
      rawPageCode: `Export this function from ${PAGE_SCRIPTS}, import it by name and pass it here, or write the script as text in this file, built only from literals and consts: it runs inside the web page, where the rules and globals of the CLI do not apply.`,
      runnerValue: "Call {{runner}} in place, as page.{{runner}}(code): read as a value (.call, .apply, .bind, Reflect.apply, a destructured name) it runs page code this rule cannot see.",
    },
    schema: [],
  },
  create(context) {
    return {
      MemberExpression(node) {
        const runner = memberName(node);
        if (!PAGE_RUNNERS.has(runner)) return;
        const { parent } = node;
        if (parent.type !== "CallExpression" || parent.callee !== node) {
          context.report({ node, messageId: "runnerValue", data: { runner } });
          return;
        }
        const code = codeOf(runner, parent.arguments);
        if (!code || isPageFunction(context, code) || (isText(typeOf(context, code)) && !mayHoldFunction(context, code))) return;
        context.report({ node: code, messageId: "rawPageCode" });
      },
      "ObjectPattern > Property"(node) {
        const runner = keyName(node.key, node.computed);
        if (PAGE_RUNNERS.has(runner)) context.report({ node, messageId: "runnerValue", data: { runner } });
      },
    };
  },
};
