// The entry sign logic (tipo === 'r' ? +1 : -1) lived in three files before
// PR #138 consolidated it in src/commands/entries/type.ts (signForType).
// Any ternary comparing a type value to 'r' outside that module is the old
// scattered sign logic. The other way around, the type a sign gives lived in
// three copies that disagreed on zero (#473): any conditional that chooses
// between 'd' and 'r' is typeForSign(), whatever its test is.
export default {
  meta: {
    type: "problem",
    docs: { description: "Ban tipo === 'r' / tipo !== 'r' sign logic, and a conditional that chooses 'd' or 'r', outside src/commands/entries/type.ts" },
    messages: {
      signLogic: "Sign logic by type must use signForType() from src/commands/entries/type.ts, not a ternary on 'r'.",
      typeLogic: "The type a value's sign gives must use typeForSign() from src/commands/entries/type.ts, not a ternary between 'd' and 'r'.",
    },
    schema: [],
  },
  create(context) {
    const filename = context.filename || '';
    const isTypeModule = filename.includes('/entries/type.ts');
    if (isTypeModule) return {};

    function isRString(node) {
      return node && node.type === 'Literal' && node.value === 'r';
    }
    function isBinaryCompareToR(node) {
      if (node.type !== 'BinaryExpression') return false;
      if (!['===', '!==', '==', '!='].includes(node.operator)) return false;
      return (isRString(node.left) || isRString(node.right)) && ['===', '!==', '==', '!='].includes(node.operator);
    }
    /** The strings a conditional can give, through nested conditionals and casts. */
    function results(node) {
      if (node.type === 'ConditionalExpression') return [...results(node.consequent), ...results(node.alternate)];
      if (['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion'].includes(node.type)) return results(node.expression);
      if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return [node.quasis[0].value.cooked];
      return node.type === 'Literal' ? [node.value] : [];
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
        }
      },
    };
  },
};
