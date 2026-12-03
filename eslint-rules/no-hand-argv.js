// A flag value read as `argv[++index]` takes whatever comes next, so
// `--running --package-manager bun@1.4.2` set the version to
// `--package-manager` (#353). The same hand-written loop kept coming back in
// new gates after #268 and #286, so the read itself is banned. Banning only
// `++`/`--` inside the brackets let `argv[(i += 1)]`, `argv.at(++i)` and
// `argv.splice(i, 2)[1]` through (#361), so the rule refuses any index that
// moves a counter while it reads, and any value taken out of a `.splice()`.
// A separate step (`const next = argv[index + 1]; index += 1;`) still read the
// next flag as the value (#390), so inside an index loop the rule names what
// is accepted: in `for (i ...; i < xs.length; ...)` the body reads `xs` at the
// counter itself or at an index that does not use it, never at `i + 1`.
import { memberName } from "./static-member.js";

/** An update or assignment inside `node`, outside a nested function. */
function steps(node) {
  if (!node || typeof node.type !== "string") return false;
  if (node.type === "UpdateExpression" || node.type === "AssignmentExpression") return true;
  if (node.type.includes("Function")) return false;
  return Object.entries(node).some(([key, value]) => {
    if (key === "parent") return false;
    if (Array.isArray(value)) return value.some(steps);
    return value !== null && typeof value === "object" && steps(value);
  });
}

const READ_METHODS = new Set(["at", "slice", "splice"]);

/** `i` read anywhere in `node`, outside a nested function. */
function mentions(node, counter) {
  if (!node || typeof node.type !== "string") return false;
  if (node.type === "Identifier") return node.name === counter;
  if (node.type.includes("Function")) return false;
  return Object.entries(node).some(([key, value]) => {
    if (key === "parent") return false;
    if (Array.isArray(value)) return value.some((item) => mentions(item, counter));
    return value !== null && typeof value === "object" && mentions(value, counter);
  });
}

/** `{ counter, array }` of a `for (...; i < xs.length; ...)` loop, where `array` is the source text of `xs`. */
function indexLoop(loop, sourceCode) {
  const { test } = loop;
  if (test?.type !== "BinaryExpression" || (test.operator !== "<" && test.operator !== "<=")) return undefined;
  if (test.left.type !== "Identifier" || test.right.type !== "MemberExpression" || memberName(test.right) !== "length") return undefined;
  return { counter: test.left.name, array: sourceCode.getText(test.right.object) };
}

/** Inside `loop`'s body, an index on its array that uses the counter but is not the counter itself. */
function readsNeighbor(index, object, loops, sourceCode) {
  if (!index) return false;
  const text = sourceCode.getText(object);
  return loops.some(({ counter, array }) => array === text && mentions(index, counter) && !(index.type === "Identifier" && index.name === counter));
}

const methodName = (call) => (call.callee.type === "MemberExpression" ? memberName(call.callee) : undefined);

/** `x.splice(...)` whose removed items are read: indexed, read by a method, or destructured. */
function readsSplice(call) {
  const { parent } = call;
  if (parent.type === "MemberExpression" && parent.object === call) return true;
  if (parent.type === "VariableDeclarator" && parent.init === call) return parent.id.type === "ArrayPattern";
  if (parent.type === "AssignmentExpression" && parent.right === call) return parent.left.type === "ArrayPattern";
  return false;
}

export default {
  meta: {
    type: "problem",
    docs: {
      description: "Flag values are read through parseValueFlag, not by stepping an index inside a read or reading past the loop counter (#353, #361, #390)",
    },
    messages: {
      handArgv:
        "Reading a flag value with argv[++index] (or argv[(i += 1)], argv.at(++i), argv.splice(i, 2)[1]) swallows the next flag as the value (#353). Take each value flag with parseValueFlag(argv, '--flag', 'a value') from scripts/git.ts (parseValueFlags for a repeatable flag), which refuses a missing value or one that looks like a flag, then walk the returned rest for booleans and unknown arguments.",
      neighbor:
        "Inside `for (i ...; i < xs.length; ...)` read `xs` only at `i`: `xs[i + 1]` reads the next item as this one's value, the hand-written flag read of #353 with the step on another line (#390). Walk the items with `for (const x of xs)` and keep a pending state (an `expectsValue` flag, as parseValueFlags in scripts/git.ts does), or take each value flag with parseValueFlag.",
    },
    schema: [],
  },
  create(context) {
    const { sourceCode } = context;
    /** The index loops whose body holds `node`; the loop's own test and update are outside the body. */
    const loopsAround = (node) => {
      const loops = [];
      for (let child = node, parent = node.parent; parent; child = parent, parent = parent.parent) {
        if (parent.type !== "ForStatement" || parent.body !== child) continue;
        const loop = indexLoop(parent, sourceCode);
        if (loop) loops.push(loop);
      }
      return loops;
    };
    return {
      MemberExpression(node) {
        if (!node.computed) return;
        if (steps(node.property)) context.report({ node, messageId: "handArgv" });
        else if (readsNeighbor(node.property, node.object, loopsAround(node), sourceCode)) context.report({ node, messageId: "neighbor" });
      },
      CallExpression(node) {
        const name = methodName(node);
        if (!READ_METHODS.has(name)) return;
        if (node.arguments.some(steps) || (name === "splice" && readsSplice(node))) {
          context.report({ node, messageId: "handArgv" });
        } else if (name === "at" && readsNeighbor(node.arguments[0], node.callee.object, loopsAround(node), sourceCode)) {
          context.report({ node, messageId: "neighbor" });
        }
      },
    };
  },
};
