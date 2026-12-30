// `value as T`, where T is a type parameter of the function (or class) around
// it, lets every caller pick the type of a value nobody checked: requireModule<T>
// took any specifier under any shape until #443, and test/ and scripts/, where
// no-type-assertion is off, could still write one (JAR-026, #525). The rule
// reads what a name resolves to, so a parameter of the asserted type itself
// (a mapped key, an `infer`, a generic function type) is not one, and a type
// alias declared over T is.
//
// Two forms return T with no cast to it (JAR-059). `never` is assignable to
// every type, so `return value as never` passes for T. And tsc compares an
// overload with its implementation only loosely, so one that returns `unknown`
// fits an overload that promises T: such an overload is refused whatever its
// parameters are, since nothing checks that the T it returns came from them.

import ts from "typescript";

const OWNERS = new Set([
  "ArrowFunctionExpression",
  "ClassDeclaration",
  "ClassExpression",
  "FunctionDeclaration",
  "FunctionExpression",
  // The signatures of an overload: of a function, and of a method.
  "TSDeclareFunction",
  "TSEmptyBodyFunctionExpression",
]);

export default {
  meta: {
    type: "problem",
    docs: { description: "Refuse a type assertion to a type parameter of the enclosing function or class (#525)" },
    messages: {
      genericCast:
        "Do not cast to `{{name}}`: it is a type parameter, so each caller picks the type of a value nothing checked. Take a reader (`read: (value: unknown) => {{name}}`) or a type guard as a parameter, map each input to its type, or return `unknown` and let the caller narrow it.",
      neverCast:
        "Do not cast to `never` in a generic function or class: `never` fits every type, so the value passes for the type parameter with nothing checked. Narrow the value, or take a reader (`read: (value: unknown) => T`) as a parameter.",
      genericOverload:
        "Do not return `{{name}}` from an overload: tsc does not check that the implementation returns it, so each caller picks the type of a value nothing checked. Write one generic signature, which tsc checks against the body, map each input to its type, or return `unknown`.",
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

    /** `never`, however it is spelled when the types are known. */
    function isNever(type) {
      const services = sourceCode.parserServices;
      if (!services?.program) return type.type === "TSNeverKeyword";
      return (services.getTypeAtLocation(type).flags & ts.TypeFlags.Never) !== 0;
    }

    const inGeneric = (node) => sourceCode.getAncestors(node).some((outer) => OWNERS.has(outer.type) && outer.typeParameters);

    function checkCast(node) {
      const name = callerChosen(node.typeAnnotation, new Set());
      if (name !== undefined) context.report({ node, messageId: "genericCast", data: { name } });
      else if (isNever(node.typeAnnotation) && inGeneric(node)) context.report({ node, messageId: "neverCast" });
    }

    function checkOverload(node) {
      // A constructor has no return type, and `declare function` has no implementation to differ from.
      if (!node.returnType || node.declare) return;
      const name = callerChosen(node.returnType, new Set());
      if (name !== undefined) context.report({ node, messageId: "genericOverload", data: { name } });
    }

    return {
      TSAsExpression: checkCast,
      TSTypeAssertion: checkCast,
      TSDeclareFunction: checkOverload,
      "MethodDefinition > TSEmptyBodyFunctionExpression": checkOverload,
    };
  },
};
