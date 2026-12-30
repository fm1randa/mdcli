// What a name in the source is bound to. A rule that accepts code because of a name asks here who owns
// it: a local `t`, `action` or `Contract` is not the one the rule means (JAR-060, JAR-062).
import { importTarget } from "./import-target.js";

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

/** Whether `identifier` names the global: nothing in the file declares or imports it. */
export const isGlobalName = (context, identifier) => (variableOf(context, identifier)?.defs.length ?? 0) === 0;

/** The module of `t()`, the catalog's messages. */
export const I18N = "src/lib/i18n/index";
