import path from "node:path";
import ts from "typescript";

// A brand (#183, #492) only means something when a constructor made the value: a loose `as EntryId`
// let any number through the typecheck as an entry ID (#277). The rule used to list the names of the
// entry ID brands, so the marks that came later could be forged, and a type predicate or an overload
// forges one without a cast (JAR-047). It now follows the mark itself: a required property keyed by a
// `declare const x: unique symbol` of this repository, whatever the type is called. An optional mark
// (RecordName) takes any plain string already, so there is nothing to forge. eslint.config.js leaves
// out the modules that hold a constructor.

// Property and type-argument steps (a union or intersection member is not one):
// deep enough for an ID inside an array inside an object.
const MAX_DEPTH = 4;

/** The `declare const x: unique symbol` that keys a property, when it is one of this repository. */
function markOf(property, checker, program) {
  const name = property.valueDeclaration?.name;
  if (name === undefined || !ts.isComputedPropertyName(name)) return undefined;
  // The type, not the name: an imported mark leads to the variable that declares it.
  const declaration = checker.getTypeAtLocation(name.expression).symbol?.valueDeclaration;
  // Symbol.iterator and its kin are properties of SymbolConstructor, not variables.
  if (declaration === undefined || !ts.isVariableDeclaration(declaration)) return undefined;
  return program.isSourceFileFromExternalLibrary(declaration.getSourceFile()) ? undefined : declaration;
}

// The marks a resolved type carries: on itself, in a union or intersection member, a type argument
// (arrays, generics) or a property. The key holds the type of the mark too: SiteUrl and SiteOrigin
// share one symbol.
function marksOf(type, { checker, program }, depth = 0, seen = new Set(), found = new Map()) {
  if (depth > MAX_DEPTH || seen.has(type)) return found;
  seen.add(type);
  const next = (inner) => marksOf(inner, { checker, program }, depth + 1, seen, found);
  if (type.isUnionOrIntersection()) type.types.forEach((member) => marksOf(member, { checker, program }, depth, seen, found));
  if (type.flags & ts.TypeFlags.Object) {
    if (type.objectFlags & ts.ObjectFlags.Reference) checker.getTypeArguments(type).forEach(next);
    for (const property of type.getProperties()) {
      const mark = markOf(property, checker, program);
      const value = checker.getTypeOfSymbol(property);
      if (mark === undefined) next(value);
      else if (!(property.flags & ts.SymbolFlags.Optional)) found.set(`${property.escapedName} ${checker.typeToString(value)}`, mark);
    }
  }
  return found;
}

/** The mark `target` carries and `source` does not, however either type is spelled (#290). */
function addedMark(target, source, services) {
  const wanted = marksOf(target, services);
  if (wanted.size === 0) return undefined;
  const held = marksOf(source, services);
  return [...wanted].find(([key]) => !held.has(key))?.[1];
}

export default {
  meta: {
    type: "problem",
    docs: { description: "Put a brand on a value only in the brand's constructor" },
    messages: {
      brandCast:
        "This gives a value the {{brand}} mark ({{file}}) with no check that makes it one. Build it with the brand's constructor: asEntryId, asEntryIdText, asOccurrenceId or answeredOccurrenceId (src/lib/entry-id-brands.ts), formatCurrency or formatMagnitude (src/utils/currency.ts), dateRange, monthRange or yearRange (src/lib/dates.ts), a constant of src/lib/meu-dinheiro-host.ts. This covers a cast, an `x is T` or `asserts x is T` predicate, and an overload whose implementation returns a value without the mark.",
      untyped: "Without type information every cast to a named type counts as one that brands a value.",
    },
    schema: [],
  },
  create(context) {
    const parser = context.sourceCode.parserServices;
    if (!parser?.program) {
      const named = (node) => {
        if (node.typeAnnotation?.type === "TSTypeReference") context.report({ node, messageId: "untyped" });
      };
      return { TSAsExpression: named, TSTypeAssertion: named };
    }
    const { program } = parser;
    const checker = program.getTypeChecker();
    const check = (node, target, source) => {
      const mark = addedMark(target, source, { checker, program });
      if (mark === undefined) return;
      const file = path.relative(context.cwd, mark.getSourceFile().fileName).split(path.sep).join("/");
      context.report({ node, messageId: "brandCast", data: { brand: mark.name.getText(), file } });
    };
    const checkCast = (node) => check(node, parser.getTypeAtLocation(node), parser.getTypeAtLocation(node.expression));
    // tsc checks an implementation against its overloads only loosely: one that returns `number`
    // fits an overload that promises an EntryId.
    const checkOverload = (node) => {
      const overload = parser.esTreeNodeToTSNodeMap.get(node);
      // Read off the node: `export default function` has no name to look up.
      const implementation = overload.symbol.declarations.find((declaration) => declaration.body);
      if (implementation === undefined) return;
      const returned = (declaration) => checker.getSignatureFromDeclaration(declaration).getReturnType();
      check(node, returned(overload), returned(implementation));
    };
    return {
      TSAsExpression: checkCast,
      TSTypeAssertion: checkCast,
      TSTypePredicate(node) {
        // `asserts x` alone names no type.
        if (node.typeAnnotation === null) return;
        const { parameterName, parent } = parser.esTreeNodeToTSNodeMap.get(node);
        // The checker gives the name in the predicate no type; its parameter has one. `this is T` has no parameter, so every mark it names counts.
        const parameter = parent.parameters.find(({ name }) => name.getText() === parameterName.getText());
        check(node, parser.getTypeAtLocation(node.typeAnnotation.typeAnnotation), checker.getTypeAtLocation(parameter));
      },
      TSDeclareFunction: checkOverload,
      "MethodDefinition[value.type='TSEmptyBodyFunctionExpression']": checkOverload,
    };
  },
};
