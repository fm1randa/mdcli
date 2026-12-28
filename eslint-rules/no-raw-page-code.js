// Playwright sends a function given to page.evaluate(...) to the web page as text, where the rules and
// globals of the CLI do not apply, so that code lives in src/lib/browser-session/page-scripts.ts
// (JAR-048). The ban used to list the inline forms it saw, so a function bound in the same file and
// `page["evaluate"](...)` passed (JAR-056). The rule names what is accepted instead: a function
// imported from the page file, or a script given as text (src/lib/captcha.ts).
import ts from "typescript";
import { importTarget } from "./import-target.js";
import { PAGE_SCRIPTS } from "./restricted-syntax.js";
import { memberName } from "./static-member.js";

/** Playwright runs the first argument of these inside the page. */
const PAGE_RUNNERS = new Set(["evaluate", "evaluateHandle", "evaluateAll", "addInitScript", "waitForFunction"]);
const PAGE_MODULE = PAGE_SCRIPTS.replace(/\.ts$/, "");

/** Whether the argument is an identifier that a named import binds to the page file. */
function isPageFunction(context, node) {
  if (node.type !== "Identifier") return false;
  const reference = context.sourceCode.getScope(node).references.find(({ identifier }) => identifier === node);
  return reference?.resolved?.defs.some(
    (def) => def.node.type === "ImportSpecifier" && importTarget(context, def.parent.source.value) === PAGE_MODULE,
  );
}

/** Whether the argument is a string. Without type information only a literal or a template is known to be one. */
function isText(context, node) {
  if (node.type === "TemplateLiteral" || typeof node.value === "string") return true;
  const services = context.sourceCode.parserServices;
  if (!services?.program) return false;
  const type = services.program.getTypeChecker().getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(node));
  return (type.flags & ts.TypeFlags.StringLike) !== 0;
}

export default {
  meta: {
    type: "problem",
    docs: { description: "Run inside the web page only a function imported from the page file, or a script given as text" },
    messages: {
      rawPageCode: `Export this function from ${PAGE_SCRIPTS}, import it by name and pass it here: it runs inside the web page, where the rules and globals of the CLI do not apply.`,
    },
    schema: [],
  },
  create(context) {
    return {
      "CallExpression[callee.type='MemberExpression'][arguments.length>0]"(node) {
        const [code] = node.arguments;
        if (!PAGE_RUNNERS.has(memberName(node.callee)) || isPageFunction(context, code) || isText(context, code)) return;
        context.report({ node: code, messageId: "rawPageCode" });
      },
    };
  },
};
