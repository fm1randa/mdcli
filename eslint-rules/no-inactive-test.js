import { memberName } from "./static-member.js";

// A test that never runs still reads as coverage: test/subcommand-coverage
// counted the CLI calls inside a `test.skip` (JAR-049). So a runner is only
// called, plainly or through .each with rows written in place, the forms that
// guard counts; everything else (skip, only, todo, if, an alias, a destructured
// form, rows that may be empty) is refused unseen.
const RUNNERS = new Set(["test", "it", "describe"]);
const DISABLED_RUNNERS = new Set(["xtest", "xit", "xdescribe"]);

// `.each([])` declares no test, and a spread or a variable may hold no row (JAR-057).
function hasRow([argument]) {
  const rows = argument?.type === "TSAsExpression" ? argument.expression : argument;
  return rows?.type === "ArrayExpression" && rows.elements.some((row) => row !== null && row.type !== "SpreadElement");
}

export default {
  meta: {
    type: "problem",
    docs: { description: "Ban tests that may not run: skip, only, todo, if and the runner used as a value" },
    messages: {
      inactive:
        "This test may never run, and it still reads as coverage. Call test(...), it(...) or describe(...) directly, or through .each([...]) with at least one row written in the array; delete a test that should not run.",
    },
    schema: [],
  },
  create(context) {
    function checkUse(identifier) {
      const { parent } = identifier;
      const each = parent.type === "MemberExpression" && memberName(parent) === "each";
      const node = each ? parent : identifier;
      const call = node.parent;
      if (call.type !== "CallExpression" || call.callee !== node || (each && !hasRow(call.arguments))) {
        context.report({ node: identifier, messageId: "inactive" });
      }
    }

    return {
      "ImportDeclaration[source.value='bun:test']"(node) {
        for (const specifier of node.specifiers) {
          const name = specifier.type === "ImportSpecifier" ? specifier.imported.name : undefined;
          if (name === undefined || DISABLED_RUNNERS.has(name)) context.report({ node: specifier, messageId: "inactive" });
          if (!RUNNERS.has(name)) continue;
          const [variable] = context.sourceCode.getDeclaredVariables(specifier);
          for (const reference of variable.references) checkUse(reference.identifier);
        }
      },
      // bun test also defines the runners as globals.
      "Program:exit"(node) {
        for (const { identifier } of context.sourceCode.getScope(node).through) {
          if (DISABLED_RUNNERS.has(identifier.name)) context.report({ node: identifier, messageId: "inactive" });
          if (RUNNERS.has(identifier.name)) checkUse(identifier);
        }
      },
    };
  },
};
