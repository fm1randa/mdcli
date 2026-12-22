// exitWithError reports and exits, so a helper that calls it can only be tested
// through a subprocess (JAR-038). In src/commands only the command itself calls
// it: a function named *Action, or the one written inside action(...). A helper
// throws an Error (message from t()), which action() reports the same way.

const ACTION_MODULE = /(^|\/)utils\/action(\.[cm]?[jt]s)?$/;
const EXIT = "exitWithError";

const nameOf = (node) => (node.type === "Identifier" ? node.name : node.value);

/** The name of a function declaration, or of the variable an arrow or function expression is bound to. */
function functionName(node) {
  if (node.id) return node.id.name;
  return node.parent.type === "VariableDeclarator" && node.parent.id.type === "Identifier" ? node.parent.id.name : undefined;
}

/** `fooAction`, or the function passed to action(...). */
function isCommand(node) {
  if (functionName(node)?.endsWith("Action")) return true;
  const { parent } = node;
  return parent.type === "CallExpression" && parent.arguments.includes(node) && parent.callee.type === "Identifier" && parent.callee.name === "action";
}

function insideCommand(node) {
  for (let current = node.parent; current; current = current.parent) {
    if (/Function/.test(current.type) && isCommand(current)) return true;
  }
  return false;
}

export default {
  meta: {
    type: "problem",
    docs: { description: "In src/commands only an *Action function calls exitWithError; a helper throws an Error (JAR-038)" },
    messages: {
      helperExit:
        "Only a command (a function named *Action, or the one inside action(...)) calls exitWithError. In a helper, throw new Error(t(...)): action() reports it and exits 1, and the helper stays testable in-process. Domain logic goes to src/lib.",
    },
    schema: [],
  },
  create(context) {
    const report = (node) => context.report({ node, messageId: "helperExit" });
    return {
      ImportDeclaration(node) {
        if (!ACTION_MODULE.test(node.source.value)) return;
        for (const specifier of node.specifiers) {
          if (specifier.type !== "ImportSpecifier") {
            report(specifier);
            continue;
          }
          if (nameOf(specifier.imported) !== EXIT) continue;
          for (const { identifier } of context.sourceCode.getDeclaredVariables(specifier)[0].references) {
            const { parent } = identifier;
            const called = parent.type === "CallExpression" && parent.callee === identifier;
            if (!called || !insideCommand(identifier)) report(identifier);
          }
        }
      },
      ExportNamedDeclaration(node) {
        if (!node.source || !ACTION_MODULE.test(node.source.value)) return;
        for (const specifier of node.specifiers) if (nameOf(specifier.local) === EXIT) report(specifier);
      },
      ExportAllDeclaration(node) {
        if (ACTION_MODULE.test(node.source.value)) report(node);
      },
    };
  },
};
