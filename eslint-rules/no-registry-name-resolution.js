// A registry record (category, tag, account) is resolved by name only in its
// owner: src/lib/category-resolution.ts or src/lib/tag-resolution.ts
// (2026-11-04: entries and categories --move-to each grew the same "prefer the
// active category" filter, and #77 and #172 gave them different failures for
// the same name; #382: the import and entries create resolved tags apart).
// Bans matching a name and checking a status in the same top-level function,
// which is how every copy reimplemented the resolution, even when the two
// halves sit in separate callbacks (two chained .filter calls).
// Same-name matching without a status check (the --edit file) is not a
// resolution and stays allowed.
const FUNCTION_TYPES = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

// The account registry checks its status through these helpers (src/lib/normalize.ts).
const STATUS_HELPERS = new Set(["isActiveAccount", "isSelectableAccount"]);

function sameNameCall(node) {
  return (
    node.type === "CallExpression" &&
    node.callee.type === "Identifier" &&
    node.callee.name === "sameName"
  );
}

function isStatusCheck(node) {
  if (node.type === "MemberExpression") {
    return (
      (node.computed && node.property.type === "Literal" && node.property.value === "status") ||
      (!node.computed && node.property.type === "Identifier" && node.property.name === "status")
    );
  }
  // Called or passed as a callback (.find(isActiveAccount)).
  return node.type === "Identifier" && STATUS_HELPERS.has(node.name);
}

function checksStatus(node) {
  const seen = new Set();
  const stack = [node];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === null || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    if (Array.isArray(current)) {
      stack.push(...current);
      continue;
    }
    if (isStatusCheck(current)) return true;
    for (const [key, value] of Object.entries(current)) {
      if (key !== "parent") stack.push(value);
    }
  }
  return false;
}

/** The outermost function around the node, or the Program for a module-level call. */
function topLevelScope(node) {
  let scope = null;
  let current = node.parent;
  while (current && current.type !== "Program") {
    if (FUNCTION_TYPES.has(current.type)) scope = current;
    current = current.parent;
  }
  return scope ?? current;
}

export default {
  meta: {
    type: "problem",
    docs: { description: "Ban reimplementing registry name resolution outside its owner" },
    messages: {
      owner:
        "Resolve a record by name through its owner: resolveCategoryReference (src/lib/category-resolution.ts) or resolveTagReference (src/lib/tag-resolution.ts). An active name wins, an ambiguous name is refused, an inactive record is refused.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        if (!sameNameCall(node)) return;
        const scope = topLevelScope(node);
        if (scope && checksStatus(scope)) context.report({ node, messageId: "owner" });
      },
    };
  },
};
