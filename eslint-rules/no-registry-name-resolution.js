// A registry record (account, category, tag) is found from what the user typed
// only in src/lib/reference.ts (#393). Every earlier copy (#77, #172, #182,
// #369, #371, #378, #382) matched a record's `nome` against the input, read the
// Aliases, or both, and each grew its own answer for a name with two owners, an
// inactive record or an unknown ID.
//
// The first version listed the comparisons it knew (`===`, `includes`,
// `sameName`...), so a name cache (`new Map(items.map((a) => [a.nome, a.id]))`),
// a Set, `Object.fromEntries`, `localeCompare` or a `switch` went through
// (#395). The rule now names where the `nome` of an `Account`, `Category` or
// `Tag` (by the type checker; without type information every `nome` counts)
// may go, outside the owner:
// - an argument of `t(...)` or of a `logger` method: shown;
// - the value of an object property, a later element of an array literal (the
//   value of a `[id, nome]` Map entry), or the second argument of `.set(...)`:
//   stored, never as a key;
// - anywhere inside the comparator passed to `.sort(...)` or `.toSorted(...)`
//   (the nearest function, not a callback nested in it).
// On the way there it may pass through `?.`, `!`, `??`, `||`, the right of `&&`, a ternary
// branch and a template literal. Anything else fails: a comparison, a string
// method, a binding (`const n = a.nome`), a destructured `nome`, a key, a
// return. The Aliases are read only by the owner: no import of `getAliases`.
// The owner exports `sameName` and `recordsNamed` for display code (the --edit
// file) that needs the same matching without resolving a reference.
const RECORD_NAMES = new Set(["Account", "Category", "Tag"]);
const RECORD_FILES = /[\\/]src[\\/]types[\\/](account|category|tag)\.ts$/;
const SORTS = new Set(["sort", "toSorted"]);
const FUNCTION_TYPES = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

function staticName(node) {
  if (!node.computed && node.property.type === "Identifier") return node.property.name;
  if (node.computed && node.property.type === "Literal" && typeof node.property.value === "string") return node.property.value;
  if (node.computed && node.property.type === "TemplateLiteral" && node.property.expressions.length === 0) {
    return node.property.quasis[0].value.cooked;
  }
  return null;
}

function keyName(property) {
  if (!property.computed && property.key.type === "Identifier") return property.key.name;
  if (property.key.type === "Literal" && typeof property.key.value === "string") return property.key.value;
  return null;
}

function isRecordType(type) {
  if (type.isUnion() || type.isIntersection()) return type.types.some(isRecordType);
  const symbol = type.aliasSymbol ?? type.getSymbol();
  return (
    symbol !== undefined &&
    RECORD_NAMES.has(symbol.getName()) &&
    (symbol.declarations ?? []).some((declaration) => RECORD_FILES.test(declaration.getSourceFile().fileName))
  );
}

/** Whether `node` evaluates to a registry record (or may); every value counts without type information. */
function recordTyped(context, node) {
  const services = context.sourceCode.parserServices;
  if (!services?.program || !services.esTreeNodeToTSNodeMap) return true;
  const checker = services.program.getTypeChecker();
  return isRecordType(checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(node)));
}

/** The node still carries the name through it: `?.`, `!`, a fallback, a ternary branch, a template. */
function carries(parent, child) {
  switch (parent.type) {
    case "ChainExpression":
    case "TSNonNullExpression":
    case "TemplateLiteral":
      return true;
    case "LogicalExpression":
      return parent.operator !== "&&" || parent.right === child;
    case "ConditionalExpression":
      return parent.test !== child;
    default:
      return false;
  }
}

function calleeIsShow(callee) {
  if (callee.type === "Identifier") return callee.name === "t";
  return callee.type === "MemberExpression" && callee.object.type === "Identifier" && callee.object.name === "logger";
}

/** The accepted places for the name once its carriers are stripped. */
function acceptedPlace(holder) {
  const { parent } = holder;
  if (parent.type === "CallExpression" && parent.arguments.includes(holder)) {
    if (calleeIsShow(parent.callee)) return true;
    return parent.callee.type === "MemberExpression" && staticName(parent.callee) === "set" && parent.arguments.indexOf(holder) === 1;
  }
  if (parent.type === "Property" && parent.value === holder) return parent.parent.type === "ObjectExpression";
  if (parent.type === "ArrayExpression") return parent.elements.indexOf(holder) > 0;
  return false;
}

/** The nearest enclosing function is a comparator passed to `.sort(...)` or `.toSorted(...)`. */
function inSortComparator(node) {
  let fn = node.parent;
  while (fn && !FUNCTION_TYPES.has(fn.type)) fn = fn.parent;
  const call = fn?.parent;
  return (
    call?.type === "CallExpression" &&
    call.arguments[0] === fn &&
    call.callee.type === "MemberExpression" &&
    SORTS.has(staticName(call.callee) ?? "")
  );
}

function accepted(read) {
  if (inSortComparator(read)) return true;
  let holder = read;
  while (holder.parent && carries(holder.parent, holder)) holder = holder.parent;
  return acceptedPlace(holder);
}

export default {
  meta: {
    type: "problem",
    docs: { description: "Find a registry record from user input only in src/lib/reference.ts" },
    messages: {
      owner:
        "An account, category or tag `nome` is only shown (an argument of t() or logger), stored as a value (an object property, a later array element such as the value of a [id, nome] Map entry, the second argument of .set) or sorted (inside a .sort comparator). To find a record from what the user typed, use src/lib/reference.ts (resolveReference, checkReference, resolveReferenceOrExit, resolveReferenceListOrExit): ID, then Alias, then name, one rule for inactive and ambiguous records. To show whether a name is shared, use recordsNamed.",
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
        if (staticName(node) !== "nome" || !recordTyped(context, node.object)) return;
        if (!accepted(node)) context.report({ node, messageId: "owner" });
      },
      ObjectPattern(node) {
        if (!node.properties.some((property) => property.type === "Property" && keyName(property) === "nome")) return;
        if (recordTyped(context, node)) context.report({ node, messageId: "owner" });
      },
    };
  },
};
