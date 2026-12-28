// `value as T`, where T is a type parameter of the function (or class) around
// it, lets every caller pick the type of a value nobody checked: requireModule<T>
// took any specifier under any shape until #443, and test/ and scripts/, where
// no-type-assertion is off, could still write one (JAR-026, #525). The rule
// reads what a name resolves to, so a parameter of the asserted type itself
// (a mapped key, an `infer`, a generic function type) is not one, and a type
// alias declared over T is.

const OWNERS = new Set([
  "ArrowFunctionExpression",
  "ClassDeclaration",
  "ClassExpression",
  "FunctionDeclaration",
  "FunctionExpression",
]);

export default {
  meta: {
    type: "problem",
    docs: { description: "Refuse a type assertion to a type parameter of the enclosing function or class (#525)" },
    messages: {
      genericCast:
        "Do not cast to `{{name}}`: it is a type parameter, so each caller picks the type of a value nothing checked. Take a reader (`read: (value: unknown) => {{name}}`) or a type guard as a parameter, map each input to its type, or return `unknown` and let the caller narrow it.",
    },
    schema: [],
  },
  create(context) {
    const { sourceCode } = context;

    /** What declares the type `identifier` names, looked up from its own scope. */
    function declarationOf(identifier) {
      for (let scope = sourceCode.getScope(identifier); scope !== null; scope = scope.upper) {
        const variable = scope.set.get(identifier.name);
        if (variable?.isTypeVariable) return variable.defs[0]?.node;
      }
      return undefined;
    }

    /** The first type parameter of a function or class that `node` names, through type aliases too. */
    function callerChosen(node, seen) {
      if (node.type === "TSTypeReference" && node.typeName.type === "Identifier") {
        const declaration = declarationOf(node.typeName);
        if (declaration?.type === "TSTypeParameter" && OWNERS.has(declaration.parent.parent.type)) return node.typeName.name;
        if (declaration?.type === "TSTypeAliasDeclaration" && !seen.has(declaration)) {
          seen.add(declaration);
          const inAlias = callerChosen(declaration.typeAnnotation, seen);
          if (inAlias !== undefined) return inAlias;
        }
      }
      for (const key of sourceCode.visitorKeys[node.type]) {
        for (const child of [node[key]].flat()) {
          const found = child ? callerChosen(child, seen) : undefined;
          if (found !== undefined) return found;
        }
      }
      return undefined;
    }

    function check(node) {
      const name = callerChosen(node.typeAnnotation, new Set());
      if (name !== undefined) context.report({ node, messageId: "genericCast", data: { name } });
    }

    return { TSAsExpression: check, TSTypeAssertion: check };
  },
};
