// A registry record (account, category, tag) is found from what the user typed
// only in src/lib/reference.ts (#393). Every earlier copy (#77, #172, #182,
// #369, #371, #378, #382) matched a record's `nome` against the input, read the
// Aliases, or both, and each grew its own answer for a name with two owners, an
// inactive record or an unknown ID.
//
// The accepted forms, outside the owner:
// - a record's `nome` is shown, stored or sorted, never compared: it may not sit
//   inside an operand of `===`, `!==`, `==` or `!=`, nor inside the receiver or an
//   argument of a string match (`includes`, `startsWith`, `endsWith`, `indexOf`,
//   `match`, `search`, `test`, `sameName`), within the same function;
// - the Aliases are read only by the owner: no import of `getAliases`.
// The owner exports `sameName` and `recordsNamed` for display code (the --edit
// file) that needs the same matching without resolving a reference.
const FUNCTION_TYPES = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);
const EQUALITY = new Set(["===", "!==", "==", "!="]);
const MATCH_METHODS = new Set(["includes", "startsWith", "endsWith", "indexOf", "match", "search", "test", "sameName"]);

function staticName(node) {
  if (!node.computed && node.property.type === "Identifier") return node.property.name;
  if (node.computed && node.property.type === "Literal" && typeof node.property.value === "string") return node.property.value;
  if (node.computed && node.property.type === "TemplateLiteral" && node.property.expressions.length === 0) {
    return node.property.quasis[0].value.cooked;
  }
  return null;
}

function isNomeRead(node) {
  return node.type === "MemberExpression" && staticName(node) === "nome";
}

/** The callee name of a call: `f(...)` or `x.f(...)`. */
function calleeName(call) {
  if (call.callee.type === "Identifier") return call.callee.name;
  if (call.callee.type === "MemberExpression") return staticName(call.callee);
  return null;
}

/** Whether `node` is a match whose operands include `child`. */
function matchesThrough(node, child) {
  if (node.type === "BinaryExpression") return EQUALITY.has(node.operator);
  if (node.type === "CallExpression" && MATCH_METHODS.has(calleeName(node) ?? "")) {
    return node.arguments.includes(child) || node.callee === child;
  }
  if (node.type === "MemberExpression" && node.object === child) {
    const call = node.parent;
    return call?.type === "CallExpression" && call.callee === node && MATCH_METHODS.has(staticName(node) ?? "");
  }
  return false;
}

export default {
  meta: {
    type: "problem",
    docs: { description: "Find a registry record from user input only in src/lib/reference.ts" },
    messages: {
      owner:
        "Resolve an account, category or tag through src/lib/reference.ts (resolveReference, checkReference, resolveReferenceOrExit, resolveReferenceListOrExit): ID, then Alias, then name, one rule for inactive and ambiguous records. To show whether a name is shared, use recordsNamed.",
      aliases: "Only src/lib/reference.ts reads the Aliases to resolve a reference; call its resolver instead of getAliases.",
    },
    schema: [],
  },
  create(context) {
    return {
      ImportSpecifier(node) {
        const imported = node.imported.type === "Identifier" ? node.imported.name : node.imported.value;
        if (imported === "getAliases") context.report({ node, messageId: "aliases" });
      },
      MemberExpression(node) {
        if (!isNomeRead(node)) return;
        let child = node;
        for (let current = node.parent; current && !FUNCTION_TYPES.has(current.type) && current.type !== "Program"; current = current.parent) {
          if (matchesThrough(current, child)) {
            context.report({ node, messageId: "owner" });
            return;
          }
          child = current;
        }
      },
    };
  },
};
