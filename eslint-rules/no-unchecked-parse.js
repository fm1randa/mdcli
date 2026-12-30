// `JSON.parse(data) as MdcliConfig` read a hand-editable file straight into a
// typed value: a `null` or a wrong field there crashed the command that read it
// (#362). What JSON.parse, `.json()` or a `get(...)` hands back is unchecked
// data from a file, a child process or the network; validate it, never cast it.
//
// The first version listed the casts it saw over the call, so a typed binding,
// a member read or a cast one step later went through (#390). The rule now
// names where the value may go: into a call parameter declared `unknown` (a
// reader of src/lib/payload.ts or a parser such as parseConfig; any call
// argument passed until #395, so `Object.assign(target, JSON.parse(text))` did
// too), into a binding declared `unknown`, or out of a function declared to
// return `unknown`. Anything else fails; a cast of the
// `unknown` binding afterwards is local/no-type-assertion's job.
import { isGlobalName } from "./binding.js";

const UNWRAP = new Set(["AwaitExpression", "ChainExpression", "TSNonNullExpression"]);
const UNTYPED = new Set(["any", "unknown", "Promise<any>", "Promise<unknown>"]);

function name(node) {
  if (node.type === "Identifier") return node.name;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  return undefined;
}

/**
 * A `get(...)` or `.get(...)` whose value is `any` or `unknown`, or a promise of
 * one: an API read or a database row, not a Map or a lookup function.
 * Needs type information; without it no `get` is a source.
 */
function untypedGet(context, call) {
  const services = context.sourceCode.parserServices;
  if (!services?.program || !services.esTreeNodeToTSNodeMap) return false;
  const checker = services.program.getTypeChecker();
  const type = checker.typeToString(checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(call)));
  return UNTYPED.has(type);
}

/** What the call reads, or undefined when it does not read unchecked data. */
function source(context, call) {
  const callee = call.callee.type === "ChainExpression" ? call.callee.expression : call.callee;
  if (callee.type === "Identifier") return callee.name === "get" && untypedGet(context, call) ? "get(...)" : undefined;
  if (callee.type !== "MemberExpression") return undefined;
  const method = name(callee.property);
  if (method === "get") return untypedGet(context, call) ? ".get(...)" : undefined;
  // A body reader takes no argument; `Response.json(body)` builds an answer.
  if (method === "json") return call.arguments.length === 0 ? ".json()" : undefined;
  if (method !== "parse") return undefined;
  const owner = callee.object.type === "MemberExpression" ? name(callee.object.property) : name(callee.object);
  return owner === "JSON" ? "JSON.parse(...)" : undefined;
}

const isUnknown = (annotation) => annotation?.typeAnnotation?.type === "TSUnknownKeyword";

/** `unknown` or `Promise<unknown>`. */
function returnsUnknown(context, fn) {
  const type = fn.returnType?.typeAnnotation;
  if (type === undefined) return false;
  if (type.type === "TSUnknownKeyword") return true;
  const args = type.typeArguments?.params ?? type.typeParameters?.params;
  return (
    type.type === "TSTypeReference" &&
    type.typeName.type === "Identifier" &&
    type.typeName.name === "Promise" &&
    isGlobalName(context, type.typeName) &&
    args?.length === 1 &&
    args[0].type === "TSUnknownKeyword"
  );
}

function enclosingFunction(node) {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type.includes("Function")) return current;
  }
  return undefined;
}

/** The variable `id` names is declared `unknown`. */
function declaredUnknown(context, id) {
  for (let scope = context.sourceCode.getScope(id); scope; scope = scope.upper) {
    const variable = scope.set.get(id.name);
    if (variable) return variable.defs.some((def) => def.node.type === "VariableDeclarator" && isUnknown(def.node.id.typeAnnotation));
  }
  return false;
}

/**
 * The parameter that receives argument `index` of the call is written `unknown`
 * (a rest parameter: `unknown[]`). The declared type is read, not the one the
 * call instantiates, so a generic parameter (`Object.assign`'s source, which
 * infers `unknown` from an `unknown` argument) or an `any` one does not pass:
 * the value would leave unchecked (#395). Needs type information; without it
 * no argument is accepted.
 */
function unknownParameter(context, call, index) {
  const services = context.sourceCode.parserServices;
  if (!services?.program || !services.esTreeNodeToTSNodeMap) return false;
  const checker = services.program.getTypeChecker();
  const signature = checker.getResolvedSignature(services.esTreeNodeToTSNodeMap.get(call));
  if (signature === undefined) return false;
  const parameters = signature.getParameters();
  const last = parameters.at(-1)?.valueDeclaration;
  const rest = last?.dotDotDotToken !== undefined;
  const declaration = index < parameters.length - (rest ? 1 : 0) ? parameters[index].valueDeclaration : rest ? last : undefined;
  if (declaration?.type === undefined) return false;
  let type = checker.getTypeFromTypeNode(declaration.type);
  if (declaration === last && rest) type = checker.getIndexTypeOfType(type, 1 /* IndexKind.Number */);
  return type !== undefined && (type.flags & 2) /* TypeFlags.Unknown */ !== 0;
}

/** The accepted places for the value: an `unknown` parameter, an `unknown` binding, or an `unknown` return. */
function accepted(context, value) {
  const { parent } = value;
  if ((parent.type === "CallExpression" || parent.type === "NewExpression") && parent.arguments.includes(value)) {
    return unknownParameter(context, parent, parent.arguments.indexOf(value));
  }
  if (parent.type === "VariableDeclarator" && parent.init === value) {
    return parent.id.type === "Identifier" && isUnknown(parent.id.typeAnnotation);
  }
  if (parent.type === "AssignmentExpression" && parent.right === value && parent.operator === "=") {
    return parent.left.type === "Identifier" && declaredUnknown(context, parent.left);
  }
  if (parent.type === "ReturnStatement") {
    const fn = enclosingFunction(parent);
    return fn !== undefined && returnsUnknown(context, fn);
  }
  if (parent.type === "ArrowFunctionExpression" && parent.body === value) return returnsUnknown(context, parent);
  return false;
}

/** The outermost node that still holds the call's value: awaits, `?.` and `!` around it. */
function holder(call) {
  let current = call;
  while (UNWRAP.has(current.parent.type)) current = current.parent;
  return current;
}

export default {
  meta: {
    type: "problem",
    docs: { description: "What JSON.parse, .json() or get(...) returns goes into an `unknown` parameter, binding or return (#362, #390, #395)" },
    messages: {
      unchecked:
        "Do not use what {{source}} returns as a typed value: it checks nothing at runtime. Pass it to a parameter declared `unknown` (a reader such as `asRecord(JSON.parse(text))`, a parser such as parseConfig in src/lib/config-shape.ts), keep it in a binding declared `unknown` (`const value: unknown = ...`) or return it from a function declared to return `unknown`, then narrow it field by field with the readers in src/lib/payload.ts (asRecord, textOrNull, numberOrNull), falling back to the default or throwing a clear t() error when it does not match.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const from = source(context, node);
        if (!from) return;
        const value = holder(node);
        if (!accepted(context, value)) context.report({ node: value, messageId: "unchecked", data: { source: from } });
      },
    };
  },
};
