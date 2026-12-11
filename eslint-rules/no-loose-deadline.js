// A test that writes 10_000 or Bun.sleep(100) drifts from the suite budget and
// times out under load (#248, #303). test/timeouts.ts is the only file that
// may contain those numbers, and src/lib/timeouts.ts the only one in src/,
// where a wait hidden as an argument (waitForSelector(page, s, 60000)) or a
// setTimeout pause cannot be found or tuned (JAR-017). The follow is one
// binding deep: a second local and an arithmetic initializer stay review. In
// test/ setTimeout is a macrotask or a scripted delay, not a suite deadline,
// so its delay is a site only under the `timers` option src/ turns on.
import { keyName, memberName } from "./static-member.js";

const TIMEOUT_NAME = /timeout|deadline/i;
const TIMERS = ["setTimeout", "setInterval"];
const GLOBALS = ["globalThis", "global", "self", "window"];
const WRAPPERS = new Set([
  "TSAsExpression",
  "TSNonNullExpression",
  "TSTypeAssertion",
  "TSSatisfiesExpression",
  "ChainExpression",
  "ParenthesizedExpression",
]);

const unwrap = (node) => {
  let current = node;
  while (current && WRAPPERS.has(current.type)) current = current.expression;
  return current;
};

const isNumericLiteral = (node) => {
  const value = unwrap(node);
  return value?.type === "Literal" && typeof value.value === "number";
};

export default {
  meta: {
    type: "problem",
    docs: { description: "Ban a handwritten deadline outside the timeouts module of its area" },
    messages: {
      loose: "Use a duration from {{owner}} instead of a handwritten number.",
    },
    schema: [
      {
        type: "object",
        properties: {
          owner: { type: "string" },
          timers: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const { sourceCode } = context;
    const { owner = "test/timeouts.ts (waitFor, POLL_DEADLINE_MS, QUIET_WINDOW_MS)", timers = false } =
      context.options[0] ?? {};

    const variableFor = (identifier) => {
      let scope = sourceCode.getScope(identifier);
      while (scope) {
        const variable = scope.set.get(identifier.name);
        if (variable) return variable;
        scope = scope.upper;
      }
      return undefined;
    };

    const isLoose = (node) => {
      const value = unwrap(node);
      if (!value) return false;
      if (isNumericLiteral(value)) return true;
      if (value.type !== "Identifier") return false;
      const def = variableFor(value)?.defs[0];
      if (!def || def.type !== "Variable" || def.node.type !== "VariableDeclarator") return false;
      return isNumericLiteral(def.node.init);
    };

    const report = (node) => context.report({ node, messageId: "loose", data: { owner } });

    const checkNamedInit = (id, init) => {
      if (id?.type !== "Identifier" || !TIMEOUT_NAME.test(id.name) || !init || !isLoose(init)) return;
      report(init);
    };

    const checkParam = (param) => {
      if (param.type === "AssignmentPattern") checkNamedInit(param.left, param.right);
    };

    const isTimeoutKey = (key, computed) => keyName(key, computed) === "timeout";

    const isNow = (node) => {
      const value = unwrap(node);
      if (value?.type !== "CallExpression") return false;
      const callee = unwrap(value.callee);
      if (callee?.type !== "MemberExpression" || memberName(callee) !== "now") return false;
      const object = callee.object;
      return object.type === "Identifier" && (object.name === "Date" || object.name === "performance");
    };

    const isGlobal = (node, name) => {
      const value = unwrap(node);
      if (value?.type === "Identifier" && value.name === name) return true;
      if (value?.type !== "MemberExpression" || memberName(value) !== name) return false;
      return value.object.type === "Identifier" && GLOBALS.includes(value.object.name);
    };

    const isBunSleep = (callee) => {
      const value = unwrap(callee);
      return value?.type === "MemberExpression" && memberName(value) === "sleep" && isGlobal(value.object, "Bun");
    };

    const isTimer = (callee) => TIMERS.some((name) => isGlobal(callee, name));

    // The parameters of a function the callee names in this file: a
    // declaration, or a const bound to a function or arrow expression.
    const calleeParams = (callee) => {
      const value = unwrap(callee);
      if (value?.type !== "Identifier") return [];
      const def = variableFor(value)?.defs[0];
      if (def?.type === "FunctionName") return def.node.params;
      if (def?.type !== "Variable" || def.node.type !== "VariableDeclarator") return [];
      const init = unwrap(def.node.init);
      const isFunction = init?.type === "ArrowFunctionExpression" || init?.type === "FunctionExpression";
      return isFunction ? init.params : [];
    };

    const paramName = (param) => {
      const target = param?.type === "AssignmentPattern" ? param.left : param;
      return target?.type === "Identifier" ? target.name : undefined;
    };

    const checkNamedArguments = (node) => {
      const params = calleeParams(node.callee);
      node.arguments.forEach((argument, index) => {
        const name = paramName(params[index]);
        if (name && TIMEOUT_NAME.test(name) && isLoose(argument)) report(argument);
      });
    };

    return {
      CallExpression(node) {
        checkNamedArguments(node);
        if (timers && isTimer(node.callee) && isLoose(node.arguments[1])) {
          report(node.arguments[1]);
        }
        if (!isBunSleep(node.callee) || node.arguments.length === 0) return;
        if (isLoose(node.arguments[0])) report(node.arguments[0]);
      },
      VariableDeclarator(node) {
        checkNamedInit(node.id, node.init);
      },
      AssignmentExpression(node) {
        if (node.left.type === "Identifier") {
          checkNamedInit(node.left, node.right);
          return;
        }
        if (node.left.type === "MemberExpression" && isTimeoutKey(node.left.property, node.left.computed) && isLoose(node.right)) {
          report(node.right);
        }
      },
      Property(node) {
        if (!isTimeoutKey(node.key, node.computed) || !isLoose(node.value)) return;
        report(node.value);
      },
      FunctionDeclaration(node) {
        node.params.forEach(checkParam);
      },
      FunctionExpression(node) {
        node.params.forEach(checkParam);
      },
      ArrowFunctionExpression(node) {
        node.params.forEach(checkParam);
      },
      BinaryExpression(node) {
        if (node.operator !== "+") return;
        if (isNow(node.left) && isLoose(node.right)) report(node.right);
        if (isNow(node.right) && isLoose(node.left)) report(node.left);
      },
    };
  },
};
