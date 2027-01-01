// An empty table cell is cell(null) from src/utils/text.ts: the import and
// sync tables repeated chalk.gray('-') next to it (Maintenance 2026-10-26).
// The call is found by what it reaches, so an alias of chalk or of gray is one
// too, and another object named chalk is not (JAR-069).
import { originOf } from "./binding.js";

/** chalk's gray; a chalk nothing in the file declares is read as the real one. */
const GRAY = new Set(["chalk.default.gray", "chalk.gray"]);

export default {
  meta: {
    type: "problem",
    docs: { description: "Ban chalk.gray('-'); use cell() from src/utils/text.ts" },
    messages: {
      rawDash: "Use cell(value) or cell(value, format) from src/utils/text.ts: it writes the gray dash for a missing value.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const [arg] = node.arguments;
        if (node.arguments.length === 1 && arg.type === "Literal" && arg.value === "-" && GRAY.has(originOf(context, node.callee))) {
          context.report({ node, messageId: "rawDash" });
        }
      },
    };
  },
};
