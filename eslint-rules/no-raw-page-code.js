// Playwright sends a function given to page.evaluate(...) to the web page as text, where the rules and
// globals of the CLI do not apply, so that code lives in src/lib/browser-session/page-scripts.ts
// (JAR-048). The ban used to list the inline forms it saw, so a function bound in the same file and
// `page["evaluate"](...)` passed (JAR-056). The rule names what is accepted instead: a function
// imported from the page file, or a script given as text (src/lib/captcha.ts). A runner is only called
// in place, never read as a value (`page.evaluate.call(...)`, `Reflect.apply(page.evaluate, ...)`), and
// a script holds no function turned into text (`${read.toString()}`), its bindings included (JAR-061).
import ts from "typescript";
import { importedAs, variableOf } from "./binding.js";
import { PAGE_SCRIPTS } from "./restricted-syntax.js";
import { keyName, memberName } from "./static-member.js";

/** Playwright runs the first argument of these inside the page. */
const PAGE_RUNNERS = new Set(["evaluate", "evaluateHandle", "evaluateAll", "addInitScript", "waitForFunction"]);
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
const isFunction = (type) => (type?.isUnion() ? type.types.some(isFunction) : (type?.getCallSignatures().length ?? 0) > 0);

/** Whether a function is a value anywhere in the expression that builds a script, or in what this file assigns to a name it reads. */
function holdsFunction(context, node, seen = new Set()) {
  if (seen.has(node)) return false;
  seen.add(node);
  const holds = (inner) => holdsFunction(context, inner, seen);
  // What a call runs is not a value of the script: `script(token)`, `text.trim()`.
  if (node.type === "CallExpression") return node.arguments.some(holds) || (node.callee.type === "MemberExpression" && holds(node.callee.object));
  if (node.type.startsWith("TS") && node.expression) return holds(node.expression);
  if (isFunction(typeOf(context, node))) return true;
  if (node.type === "Identifier") return (variableOf(context, node)?.references ?? []).some(({ writeExpr }) => writeExpr && holds(writeExpr));
  return context.sourceCode.visitorKeys[node.type]
    .filter((key) => key !== "property" || node.computed)
    .some((key) => [node[key]].flat().some((child) => child && holds(child)));
}

export default {
  meta: {
    type: "problem",
    docs: { description: "Run inside the web page only a function imported from the page file, or a script given as text" },
    messages: {
      rawPageCode: `Export this function from ${PAGE_SCRIPTS}, import it by name and pass it here: it runs inside the web page, where the rules and globals of the CLI do not apply.`,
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
        const [code] = parent.arguments;
        if (!code || isPageFunction(context, code) || (isText(typeOf(context, code)) && !holdsFunction(context, code))) return;
        context.report({ node: code, messageId: "rawPageCode" });
      },
      "ObjectPattern > Property"(node) {
        const runner = keyName(node.key, node.computed);
        if (PAGE_RUNNERS.has(runner)) context.report({ node, messageId: "runnerValue", data: { runner } });
      },
    };
  },
};
