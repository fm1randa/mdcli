// The entry sign logic (tipo === 'r' ? +1 : -1) lived in three files before
// PR #138 consolidated it in src/commands/entries/type.ts (signForType).
// Any ternary comparing a type value to 'r' outside that module is the old
// scattered sign logic. The other way around, the type a sign gives lived in
// three copies that disagreed on zero (#473): any conditional that chooses
// between 'd' and 'r' is typeForSign(), whatever its test is. "No type is an
// expense" was written wherever an entry was read (#485): any default of 'd'
// is typeOrExpense() from src/lib/entry-type.ts.
/** A result that is not a literal, such as the type itself. */
const VALUE = Symbol('value');

export default {
  meta: {
    type: "problem",
    docs: { description: "Ban tipo === 'r' / tipo !== 'r' sign logic, a conditional that chooses 'd' or 'r', and a default of 'd', outside src/commands/entries/type.ts and src/lib/entry-type.ts" },
    messages: {
      signLogic: "Sign logic by type must use signForType() from src/commands/entries/type.ts, not a ternary on 'r'.",
      typeLogic: "The type a value's sign gives must use typeForSign() from src/commands/entries/type.ts, not a ternary between 'd' and 'r'.",
      typeDefault: "The type of an entry without one must use typeOrExpense() from src/lib/entry-type.ts, not a default of 'd'.",
    },
    schema: [],
  },
  create(context) {
    const filename = context.filename || '';
    // equivalent-mutant logical -- eslint.config.js already ignores both files for this rule, so it never runs on them.
    const isTypeModule = filename.includes('/entries/type.ts') || filename.endsWith('/lib/entry-type.ts');
    if (isTypeModule) return {};

    function isRString(node) {
      return node && node.type === 'Literal' && node.value === 'r';
    }
    function isBinaryCompareToR(node) {
      if (node.type !== 'BinaryExpression') return false;
      if (!['===', '!==', '==', '!='].includes(node.operator)) return false;
      return (isRString(node.left) || isRString(node.right)) && ['===', '!==', '==', '!='].includes(node.operator);
    }
    /** What a conditional can give, through nested conditionals and casts: a literal's value, or VALUE for anything else. */
    function results(node) {
      if (node.type === 'ConditionalExpression') return [...results(node.consequent), ...results(node.alternate)];
      if (['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion'].includes(node.type)) return results(node.expression);
      if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return [node.quasis[0].value.cooked];
      if (node.type === 'Identifier' && node.name === 'undefined') return [undefined];
      return [node.type === 'Literal' ? node.value : VALUE];
    }
    /** `tipo ? tipo : 'd'`: one branch keeps a value, another gives 'd'. */
    function isDefault(node) {
      const own = results(node);
      return own.includes('d') && own.includes(VALUE);
    }
    /** Reports a default of 'd': `x ?? 'd'`, `x ??= 'd'`, a parameter `(x = 'd')`. A ternary that reports itself is left to it. */
    function checkDefault(node) {
      const own = results(node.right);
      if (own.includes('d') && !own.includes('r') && !own.includes(VALUE)) context.report({ node, messageId: "typeDefault" });
    }
    return {
      ConditionalExpression(node) {
        if (isBinaryCompareToR(node.test)) {
          context.report({ node, messageId: "signLogic" });
          return;
        }
        const own = results(node);
        // A nested conditional that already chooses both is reported by itself.
        const nested = [node.consequent, node.alternate].some((branch) => ['d', 'r'].every((type) => results(branch).includes(type)));
        if (!nested && own.includes('d') && own.includes('r')) {
          context.report({ node, messageId: "typeLogic" });
          return;
        }
        // The innermost default is the one reported.
        if (!nested && isDefault(node) && ![node.consequent, node.alternate].some(isDefault)) {
          context.report({ node, messageId: "typeDefault" });
        }
      },
      LogicalExpression(node) {
        if (node.operator !== '&&') checkDefault(node);
      },
      AssignmentExpression(node) {
        if (['??=', '||='].includes(node.operator)) checkDefault(node);
      },
      AssignmentPattern: checkDefault,
    };
  },
};
