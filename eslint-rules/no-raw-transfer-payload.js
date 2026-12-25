// A transfer and an invoice payment are saved the same way (mdb.js 46041), and each command used to
// assemble that body on its own: `entries update` sent `transferencia: finalType === 'p'` on the
// ordinary PUT, which the API refuses for every invoice payment (#457). The builders now have an
// owner (#476, #479) and eslint.config.js lists their files; anywhere else, writing a field only a
// transfer carries, or a `transferencia` that is not the literal false, is a second copy (JAR-051).
import { keyName, memberName } from "./static-member.js";

// `contaT` is left out: the close-invoice request names the paying account by it (cards-invoice-write.ts),
// and no transfer goes without the fields below.
const TRANSFER_FIELDS = new Set([
  "contaOrigem", "contaDestino", "dataPrevistaDestino", "valorT", "valorPrevistoT", "valorEfetivoT",
]);

/** The transfer field this write sets, if it is one: an ordinary entry sends only `transferencia: false`. */
function transferField(name, value) {
  if (TRANSFER_FIELDS.has(name)) return name;
  if (name !== "transferencia") return undefined;
  return value.type === "Literal" && value.value === false ? undefined : name;
}

/** `const X: Contract<T> = { … }` lists the fields of an API answer (src/lib/api/contract.ts), not a body. */
const isContract = (node) => node.type === "VariableDeclarator" && node.id.typeAnnotation?.typeAnnotation.typeName?.name === "Contract";

export default {
  meta: {
    type: "problem",
    docs: { description: "Assemble the payload of a transfer or an invoice payment only in its builders" },
    messages: {
      rawTransfer:
        "Do not write {{field}} here: only a transfer or an invoice payment carries it, and its rules have one owner. Take the fields from transferFields (src/commands/entries/create-transfer.ts), buildTransferPayload (src/commands/entries/update-transfer.ts) or asTransfer (src/commands/entries/import/transfer.ts). An ordinary entry sends only `transferencia: false`.",
    },
    schema: [],
  },
  create(context) {
    const check = (node, name, value) => {
      const field = transferField(name, value);
      if (field === undefined || context.sourceCode.getAncestors(node).some(isContract)) return;
      context.report({ node, messageId: "rawTransfer", data: { field } });
    };
    return {
      // A key of an ObjectPattern is a read.
      "ObjectExpression > Property": (node) => check(node, keyName(node.key, node.computed), node.value),
      "AssignmentExpression[left.type='MemberExpression']": (node) => check(node, memberName(node.left), node.right),
    };
  },
};
