// A registry record (account, category, tag) is found from what the user typed
// only in src/lib/reference.ts (#393). Every earlier copy (#77, #172, #182,
// #369, #371, #378, #382) matched a record's `nome` against the input, read the
// Aliases, or both, and each grew its own answer for a name with two owners, an
// inactive record or an unknown ID.
//
// A list of the comparisons it knew let a name cache, a Set or a `switch`
// through (#395), and following the `.nome` syntax lost the name once it was
// copied: to a property, a Map value, a spread or a structural parameter (#409).
// The `nome` of an `Account`, `Category` or `Tag` is now typed `RecordName`
// (src/types/record-name.ts), and the rule follows that type, outside the owner:
// - a member read of a `RecordName` (`a.nome`, `x.label`, `a[K]`, a spread
//   copy's `.nome`) only goes to an argument of `t(...)` or of a `logger`
//   method, the value of an object property, a later element of an array
//   literal (the value of a `[id, nome]` Map entry), the second argument of
//   `.set(...)`, or a comparison of the two parameters of a `.sort(...)` or
//   `.toSorted(...)` comparator (after `.toLowerCase()` and the like, or through
//   `localeCompare`); a binding, a destructured `nome` and a return fail;
// - any other `RecordName` value (a binding, a Map lookup, a destructured
//   entry) is never a comparison operand, a `switch` value, the target or
//   argument of a string method, a key (`.has`, `.get`, `.set`, `.add`,
//   `.delete`, `includes`, `indexOf`, a computed member or object key) or the
//   key of a new Map or Set;
// - a `t(...)` message or a template that carries the name counts as the name;
// - a record goes into a parameter only if the parameter keeps `RecordName`: a
//   structural `{ nome: string }` would drop the type.
// On the way it may pass through `?.`, `!`, `??`, `||`, the right of `&&`, a
// ternary branch and a template literal. Without type information every `.nome`
// counts. The Aliases are read only by the owner: no import of `getAliases`.
// The owner exports `sameName` and `recordsNamed` for display code (the --edit
// file) that needs the same matching without resolving a reference.
import ts from "typescript";
import { I18N, isImportOf } from "./binding.js";

const LOGGER = "src/utils/logger";
const RECORD_NAME_FILE = /[\\/]src[\\/]types[\\/]record-name\.ts$/;
const SORTS = new Set(["sort", "toSorted"]);
const FUNCTION_TYPES = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);
const COMPARISONS = new Set(["===", "!==", "==", "!=", "<", ">", "<=", ">="]);
const KEY_METHODS = new Set(["has", "get", "add", "delete", "includes", "indexOf", "lastIndexOf"]);
const COLLECTIONS = new Set(["Map", "Set"]);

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

/** The type checker, or null without type information. */
function typeTools(context) {
  const services = context.sourceCode.parserServices;
  if (!services?.program || !services.esTreeNodeToTSNodeMap) return null;
  const checker = services.program.getTypeChecker();
  return { checker, typeOf: (node) => checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(node)), tsNode: (node) => services.esTreeNodeToTSNodeMap.get(node) };
}

/** Whether `type` is (or may be) a RecordName: the intersection that carries the mark of src/types/record-name.ts. */
function isRecordName(type) {
  if (type.isUnion()) return type.types.some(isRecordName);
  if (!type.isIntersection()) return false;
  return type.types.some((part) =>
    part.getProperties().some((property) =>
      (property.declarations ?? []).some((declaration) => RECORD_NAME_FILE.test(declaration.getSourceFile().fileName))));
}

/** A string, a string literal, or a branded string such as RecordName. */
function stringTyped(type) {
  if (type.isIntersection()) return type.types.some(stringTyped);
  return (type.flags & ts.TypeFlags.StringLike) !== 0;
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

// The t() of the catalogs and the logger of the CLI: another function of that name may compare the name it gets (JAR-062).
function isMessage(context, node) {
  return node.type === "CallExpression" && isImportOf(context, node.callee, I18N, "t");
}

function isShown(context, call) {
  return isMessage(context, call) || (call.callee.type === "MemberExpression" && isImportOf(context, call.callee.object, LOGGER, "logger"));
}

/** The outermost node that still carries `node`; with `throughMessages`, a `t(...)` message counts as the name too. */
function climb(context, node, throughMessages) {
  let holder = node;
  for (;;) {
    const { parent } = holder;
    if (parent && carries(parent, holder)) holder = parent;
    else if (throughMessages && parent && isMessage(context, parent) && parent.arguments.includes(holder)) holder = parent;
    else return holder;
  }
}

/** The holder is used to find something by the name: compared, switched on, searched with or used as a key. */
function lookupPlace(holder) {
  const { parent } = holder;
  if (!parent) return false;
  switch (parent.type) {
    case "BinaryExpression":
      return COMPARISONS.has(parent.operator);
    case "SwitchStatement":
      return parent.discriminant === holder;
    case "SwitchCase":
      return parent.test === holder;
    case "MemberExpression":
      return parent.object === holder ? parent.parent.type === "CallExpression" && parent.parent.callee === parent : parent.computed;
    case "Property":
      return parent.computed && parent.key === holder;
    case "CallExpression": {
      if (!parent.arguments.includes(holder) || parent.callee.type !== "MemberExpression") return false;
      const method = staticName(parent.callee) ?? "";
      return KEY_METHODS.has(method) || (method === "set" && parent.arguments[0] === holder);
    }
    default:
      return false;
  }
}

/** The accepted places for a member read once its carriers are stripped. */
function acceptedPlace(context, holder) {
  const { parent } = holder;
  if (parent.type === "CallExpression" && parent.arguments.includes(holder)) {
    if (isShown(context, parent)) return !lookupPlace(climb(context, parent, true));
    return parent.callee.type === "MemberExpression" && staticName(parent.callee) === "set" && parent.arguments.indexOf(holder) === 1;
  }
  if (parent.type === "Property" && parent.value === holder) return parent.parent.type === "ObjectExpression";
  if (parent.type === "ArrayExpression") return parent.elements.indexOf(holder) > 0;
  return false;
}

/** The identifier a value is read from: `a` for `a.nome.toLowerCase()`. */
function rootName(node) {
  let current = node;
  for (;;) {
    if (current.type === "ChainExpression" || current.type === "TSNonNullExpression") current = current.expression;
    else if (current.type === "MemberExpression") current = current.object;
    else if (current.type === "CallExpression" && current.callee.type === "MemberExpression") current = current.callee.object;
    else return current.type === "Identifier" ? current.name : null;
  }
}

/** The comparator `node` sits in, when its nearest function is passed to `.sort(...)` or `.toSorted(...)`. */
function sortComparator(node) {
  let fn = node.parent;
  while (fn && !FUNCTION_TYPES.has(fn.type)) fn = fn.parent;
  const call = fn?.parent;
  const sorts = call?.type === "CallExpression" && call.arguments[0] === fn && call.callee.type === "MemberExpression" && SORTS.has(staticName(call.callee) ?? "");
  return sorts ? fn : null;
}

/** The name is one side of a comparison between the two parameters of a sort comparator. */
function comparesParameters(read) {
  const comparator = sortComparator(read);
  if (!comparator) return false;
  const params = comparator.params.flatMap((param) => (param.type === "Identifier" ? [param.name] : []));
  let side = read;
  // Walk up the method chain the name is read through (`.toLowerCase()`), stopping at a localeCompare.
  for (;;) {
    const { parent } = side;
    if (parent.type === "ChainExpression" || parent.type === "TSNonNullExpression") side = parent;
    else if (parent.type === "MemberExpression" && parent.object === side && staticName(parent) !== "localeCompare" && parent.parent.type === "CallExpression" && parent.parent.callee === parent) side = parent.parent;
    else break;
  }
  const { parent } = side;
  let other = null;
  if (parent.type === "BinaryExpression" && COMPARISONS.has(parent.operator)) other = parent.left === side ? parent.right : parent.left;
  else if (parent.type === "MemberExpression" && parent.object === side && staticName(parent) === "localeCompare") other = parent.parent.arguments[0];
  else if (parent.type === "CallExpression" && parent.arguments[0] === side && parent.callee.type === "MemberExpression" && staticName(parent.callee) === "localeCompare") other = parent.callee.object;
  const own = rootName(side);
  const theirs = other ? rootName(other) : null;
  return own !== null && theirs !== null && own !== theirs && params.includes(own) && params.includes(theirs);
}

/** Whether the properties a value carries as RecordName stay RecordName in `target`. */
function dropsRecordName(checker, source, target) {
  if (checker.isArrayType(source) && checker.isArrayType(target)) {
    return dropsRecordName(checker, checker.getTypeArguments(source)[0], checker.getTypeArguments(target)[0]);
  }
  return source.getProperties().some((property) => {
    const kept = target.getProperty(property.getName());
    if (!kept) return false;
    return isRecordName(checker.getTypeOfSymbol(property)) && !isRecordName(checker.getTypeOfSymbol(kept));
  });
}

export default {
  meta: {
    type: "problem",
    docs: { description: "Find a registry record from user input only in src/lib/reference.ts" },
    messages: {
      owner:
        "An account, category or tag name (RecordName) is only shown (an argument of t() or logger), stored as a value (an object property, a later array element such as the value of a [id, nome] Map entry, the second argument of .set) or sorted (comparing the two parameters of a .sort comparator); a copy of it is never compared, switched on, searched with or used as a key. To find a record from what the user typed, use src/lib/reference.ts (resolveReference, checkReference, resolveReferenceOrThrow, resolveReferenceListOrThrow): ID, then Alias, then name, one rule for inactive and ambiguous records. To show whether a name is shared, use recordsNamed.",
      dropped:
        "This parameter types the record's name as a plain string, which drops RecordName and lets the name be compared unseen. Keep the record type (Account, Category, Tag) or a generic, and resolve a name the user typed through src/lib/reference.ts.",
      aliases: "Only src/lib/reference.ts reads the Aliases to resolve a reference; call its resolver instead of getAliases.",
    },
    schema: [],
  },
  create(context) {
    const types = typeTools(context);
    const named = (node) => isRecordName(types.typeOf(node));
    const reported = [];
    const report = (node, messageId) => {
      reported.push(node);
      context.report({ node, messageId });
    };
    const within = (outer) => reported.some((node) => node.range[0] >= outer.range[0] && node.range[1] <= outer.range[1]);

    /** The binding `id` reads was already reported: a binding of a name, or a destructured `nome`. */
    function fromReport(id) {
      for (let scope = context.sourceCode.getScope(id); scope; scope = scope.upper) {
        const definition = scope.set.get(id.name)?.defs[0];
        if (!definition) continue;
        if (definition.type === "Variable" && within(definition.node)) return true;
        const pattern = definition.name.parent?.parent;
        return pattern?.type === "ObjectPattern" && reported.includes(pattern);
      }
      return false;
    }

    /** An array of names searched with `includes` or `indexOf`. */
    function searchedNames(holder, type) {
      const { parent } = holder;
      if (parent.type !== "MemberExpression" || parent.object !== holder || !["includes", "indexOf", "lastIndexOf"].includes(staticName(parent) ?? "")) return false;
      return types.checker.isArrayType(type) && isRecordName(types.checker.getTypeArguments(type)[0]);
    }

    /** An argument of a method call; a lookup when the method is a string's: `input.startsWith(name)`. */
    function methodArgument(holder) {
      const { parent } = holder;
      return parent.type === "CallExpression" && parent.arguments.includes(holder) && parent.callee.type === "MemberExpression";
    }

    function checkValue(node) {
      const holder = climb(context, node, true);
      const lookup = lookupPlace(holder);
      if ((!lookup && !methodArgument(holder)) || comparesParameters(node)) return;
      const type = types.typeOf(node);
      if (!isRecordName(type) && !(lookup && searchedNames(holder, type))) return;
      if (!lookup && !stringTyped(types.checker.getNonNullableType(types.typeOf(holder.parent.callee.object)))) return;
      if (node.type === "Identifier" && fromReport(node)) return;
      report(node, "owner");
    }

    function checkParameter(fn) {
      const contextual = types.checker.getContextualType(types.tsNode(fn));
      const signature = contextual?.getCallSignatures()[0];
      if (!signature) return;
      fn.params.forEach((param, index) => {
        const declared = signature.getParameters()[index];
        if (!param.typeAnnotation || !declared) return;
        if (dropsRecordName(types.checker, types.checker.getTypeOfSymbol(declared), types.typeOf(param))) report(param, "dropped");
      });
    }

    function checkArgument(argument) {
      if (FUNCTION_TYPES.has(argument.type)) return checkParameter(argument);
      // A literal built here stores the name as a value, which the member read already checked.
      if (["SpreadElement", "ObjectExpression", "ArrayExpression"].includes(argument.type)) return;
      const target = types.checker.getContextualType(types.tsNode(argument));
      if (target && dropsRecordName(types.checker, types.typeOf(argument), target)) report(argument, "dropped");
    }

    return {
      ImportSpecifier(node) {
        const imported = node.imported.type === "Identifier" ? node.imported.name : node.imported.value;
        if (imported === "getAliases") report(node, "aliases");
      },
      MemberExpression(node) {
        if (!types) {
          if (staticName(node) === "nome" && !acceptedPlace(context, climb(context, node, false)) && !sortComparator(node)) report(node, "owner");
          return;
        }
        if (comparesParameters(node) || acceptedPlace(context, climb(context, node, false))) return;
        if (named(node)) report(node, "owner");
      },
      ObjectPattern(node) {
        const destructured = node.properties.filter((property) => property.type === "Property" && keyName(property) === "nome");
        if (destructured.length === 0) return;
        if (!types || destructured.some((property) => named(property.value))) report(node, "owner");
      },
      Identifier(node) {
        if (types) checkValue(node);
      },
      CallExpression(node) {
        if (!types) return;
        checkValue(node);
        node.arguments.forEach(checkArgument);
      },
      "NewExpression:exit"(node) {
        if (!types || node.callee.type !== "Identifier" || !COLLECTIONS.has(node.callee.name) || within(node)) return;
        const type = types.typeOf(node);
        const [key] = type.objectFlags & ts.ObjectFlags.Reference ? types.checker.getTypeArguments(type) : [];
        if (key && isRecordName(key)) report(node, "owner");
      },
    };
  },
};
