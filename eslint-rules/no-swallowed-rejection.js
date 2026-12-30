// `.catch(() => null)` on a page read hid every error, not only the navigation
// it was written for: a broken page looked like a logged-out session (#489).
//
// The rule names what a rejection handler must do: read its error, and, when it
// can answer a constant, also throw what it does not expect. A handler that
// ignores the error, an empty one included, answers for errors nobody named.
import { isGlobalName } from "./binding.js";
import { memberName } from "./static-member.js";

const FUNCTIONS = new Set(["ArrowFunctionExpression", "FunctionExpression", "FunctionDeclaration"]);
const CASTS = new Set(["TSAsExpression", "TSTypeAssertion", "TSNonNullExpression", "TSSatisfiesExpression"]);

function uncast(node) {
  let current = node;
  while (CASTS.has(current.type)) current = current.expression;
  return current;
}

/** A value fixed in the source: a literal, `undefined`, `void 0`, `-1`, `[]`, `{ ok: false }`. */
function constant(value) {
  const node = uncast(value);
  switch (node.type) {
    case "Literal":
      return true;
    case "Identifier":
      return node.name === "undefined";
    case "TemplateLiteral":
      return node.expressions.length === 0;
    case "UnaryExpression":
      return constant(node.argument);
    case "ArrayExpression":
      return node.elements.every((element) => element !== null && constant(element));
    case "ObjectExpression":
      return node.properties.every((property) => property.type === "Property" && constant(property.value));
    default:
      return false;
  }
}

/** The values an expression can give, through ternaries and the right of `&&`, `||` and `??`. */
function results(value) {
  const node = uncast(value);
  if (node.type === "ConditionalExpression") return [...results(node.consequent), ...results(node.alternate)];
  if (node.type === "LogicalExpression") return [...results(node.left), ...results(node.right)];
  return [node];
}

const isReject = (context, node) =>
  node.type === "CallExpression" &&
  node.callee.type === "MemberExpression" &&
  node.callee.object.type === "Identifier" &&
  node.callee.object.name === "Promise" &&
  isGlobalName(context, node.callee.object) &&
  memberName(node.callee) === "reject";

/** What the handler's own body does; a nested function answers for itself. */
function outcomes(context, handler) {
  const returned = [];
  let rethrows = false;
  const visit = (node) => {
    if (FUNCTIONS.has(node.type)) return;
    if (node.type === "ThrowStatement") rethrows = true;
    if (node.type === "ReturnStatement") returned.push(...(node.argument ? results(node.argument) : []));
    // equivalent-mutant nullish -- the parser gives the keys of every node type it builds, so the fallback never runs.
    for (const key of context.sourceCode.visitorKeys[node.type] ?? []) {
      for (const child of [node[key]].flat()) if (child) visit(child);
    }
  };
  if (handler.body.type === "BlockStatement") visit(handler.body);
  else returned.push(...results(handler.body));
  return { returned, rethrows: rethrows || returned.some((node) => isReject(context, node)) };
}

function readsError(context, handler) {
  if (handler.params.length === 0) return false;
  const variables = context.sourceCode.getDeclaredVariables(handler);
  return variables.some((variable) => variable.defs[0]?.type === "Parameter" && variable.references.some((reference) => reference.isRead()));
}

/** The function a handler argument is, or the one of this file its name is bound to. */
function handlerFunction(context, argument) {
  const node = uncast(argument);
  if (FUNCTIONS.has(node.type)) return node;
  if (node.type !== "Identifier") return undefined;
  for (let scope = context.sourceCode.getScope(node); scope; scope = scope.upper) {
    const definition = scope.set.get(node.name)?.defs[0];
    if (!definition) continue;
    if (definition.type === "FunctionName") return definition.node;
    const init = definition.type === "Variable" && definition.node.init ? uncast(definition.node.init) : undefined;
    return init && FUNCTIONS.has(init.type) ? init : undefined;
  }
  return undefined;
}

export default {
  meta: {
    type: "problem",
    docs: { description: "A rejection handler reads its error and never answers a constant for every error (#489)" },
    messages: {
      ignored:
        "This rejection handler ignores its error, so it hides every failure, not only the one it expects. Read the error and throw it again unless it is the expected one, as readUnlessGone does in src/lib/browser-session/page-read.ts; when any failure really has the same outcome, use try/catch and record that outcome there.",
      constant:
        "This rejection handler answers a constant for every error. Return it only for the error you expect and throw the others, as readUnlessGone does in src/lib/browser-session/page-read.ts; when any failure really has the same outcome, use try/catch and record that outcome there.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = uncast(node.callee);
        if (callee.type !== "MemberExpression") return;
        const method = memberName(callee);
        const argument = method === "catch" ? node.arguments[0] : method === "then" ? node.arguments[1] : undefined;
        const handler = argument && handlerFunction(context, argument);
        if (!handler) return;
        const { returned, rethrows } = outcomes(context, handler);
        if (!readsError(context, handler)) {
          if (!rethrows) context.report({ node: argument, messageId: "ignored" });
        } else if (!rethrows && returned.some(constant)) {
          context.report({ node: argument, messageId: "constant" });
        }
      },
    };
  },
};
