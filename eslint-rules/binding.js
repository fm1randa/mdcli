// What a name in the source is bound to. A rule that accepts code because of a name asks here who owns
// it: a local `t`, `action` or `Contract` is not the one the rule means (JAR-060, JAR-062).
import { importTarget } from "./import-target.js";
import { keyName, memberName } from "./static-member.js";

/** The variable or type `identifier` names, looked up from its own scope. */
export function variableOf(context, identifier) {
  for (let scope = context.sourceCode.getScope(identifier); scope; scope = scope.upper) {
    const variable = scope.set.get(identifier.name);
    if (variable) return variable;
  }
  return undefined;
}

/** `{ module, name }` of the export a named import binds `identifier` to, under any alias, or undefined. */
export function importedAs(context, identifier) {
  const node = variableOf(context, identifier)?.defs[0]?.node;
  if (node?.type !== "ImportSpecifier") return undefined;
  const { imported, parent } = node;
  return { module: importTarget(context, parent.source.value), name: imported.type === "Identifier" ? imported.name : imported.value };
}

/** Whether `node` is an identifier bound to the export `name` of `module`, a repository path without its extension. */
export function isImportOf(context, node, module, name) {
  const imported = node.type === "Identifier" ? importedAs(context, node) : undefined;
  return imported?.module === module && imported.name === name;
}

/** The key path of `name` inside a declaration's pattern: `[]` for `const name`, `["a", "b"]` for `const { a: { b: name } }`. */
function patternPath(pattern, name) {
  if (pattern === name) return [];
  if (pattern.type === "AssignmentPattern") return patternPath(pattern.left, name);
  if (pattern.type !== "ObjectPattern") return undefined;
  for (const property of pattern.properties) {
    if (property.type !== "Property") continue;
    const rest = patternPath(property.value, name);
    if (rest) return [keyName(property.key, property.computed), ...rest];
  }
  return undefined;
}

/**
 * What an expression reads, by its owner and under any alias: `bun:test.expect`, `chalk.default.gray`, or `Bun.file`
 * for a global. A parameter, a function of the file or a computed value has none.
 */
export function originOf(context, node, seen = new Set()) {
  if (node.type.startsWith("TS") && node.expression) return originOf(context, node.expression, seen);
  const join = (base, path) => (base === undefined || path.includes(undefined) ? undefined : [base, ...path].join("."));
  if (node.type === "MemberExpression") return join(originOf(context, node.object, seen), [memberName(node)]);
  if (node.type !== "Identifier") return undefined;
  const variable = variableOf(context, node);
  const definition = variable?.defs[0];
  if (!definition) return node.name;
  if (seen.has(variable)) return undefined;
  seen.add(variable);
  if (definition.type === "ImportBinding") {
    const module = importTarget(context, definition.parent.source.value);
    if (definition.node.type === "ImportNamespaceSpecifier") return module;
    return join(module, [importedAs(context, node)?.name ?? "default"]);
  }
  if (definition.type !== "Variable" || !definition.node.init) return undefined;
  const path = patternPath(definition.node.id, definition.name);
  return path && join(originOf(context, definition.node.init, seen), path);
}

/** Whether `identifier` names the global: nothing in the file declares or imports it. */
export const isGlobalName = (context, identifier) => !variableOf(context, identifier)?.defs.length;

/** The module of `t()`, the catalog's messages. */
export const I18N = "src/lib/i18n/index";
