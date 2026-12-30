// A transfer and an invoice payment are saved the same way (mdb.js 46041), and each command used to
// assemble that body on its own: `entries update` sent `transferencia: finalType === 'p'` on the
// ordinary PUT, which the API refuses for every invoice payment (#457). The builders now have an
// owner (#476, #479) and eslint.config.js lists their files; anywhere else, writing a field only a
// transfer carries, or a `transferencia` that is not the literal false, is a second copy (JAR-051).
import path from "node:path";
import ts from "typescript";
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
  return value?.type === "Literal" && value.value === false ? undefined : name;
}

const CONTRACT_FILE = "src/lib/api/contract.ts";

/**
 * Whether a type name is the `Contract` CONTRACT_FILE declares, whatever the file calls it. Any local
 * type called `Contract` used to pass (JAR-060); without type information none does.
 */
function isContract(context, typeName) {
  const services = context.sourceCode.parserServices;
  if (!typeName || !services?.program) return false;
  const checker = services.program.getTypeChecker();
  const named = checker.getSymbolAtLocation(services.esTreeNodeToTSNodeMap.get(typeName));
  const symbol = named && named.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(named) : named;
  return symbol?.name === "Contract" && (symbol.declarations ?? []).some((declaration) =>
    path.relative(context.cwd, declaration.getSourceFile().fileName).split(path.sep).join("/") === CONTRACT_FILE);
}

/**
 * `const X: Contract<T> = { … }` lists the fields of an API answer, not a body. Only its own keys do:
 * an object nested in one is as free as any other (JAR-055).
 */
const isContractKey = (context, { parent: object }) =>
  object.parent.type === "VariableDeclarator" && isContract(context, object.parent.id.typeAnnotation?.typeAnnotation.typeName);

/** The calls that take a key as an argument: `(target, key, value)`. */
const KEYED_WRITES = new Set(["Reflect.set", "Reflect.defineProperty", "Object.defineProperty"]);

/** `Reflect.set` for `Reflect.set(…)`, `Reflect["set"](…)` and `globalThis.Reflect.set(…)`. */
function calledName(callee) {
  const { object } = callee;
  const owner = object.type === "MemberExpression" ? memberName(object) : object.name;
  return `${owner}.${memberName(callee)}`;
}

/** The expression under `as const` and other type wrappers. */
const unwrap = (node) => (node?.type.startsWith("TS") ? unwrap(node.expression) : node);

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
      if (field !== undefined) context.report({ node, messageId: "rawTransfer", data: { field } });
    };
    // The key is an argument or an array element here, so a bare identifier is a variable.
    const checkKey = (key, value) => key && check(key, keyName(unwrap(key), true), unwrap(value));
    return {
      // A key of an ObjectPattern is a read.
      "ObjectExpression > Property"(node) {
        if (!isContractKey(context, node)) check(node, keyName(node.key, node.computed), node.value);
      },
      // A field without a value only declares its type.
      "PropertyDefinition[value]": (node) => check(node, keyName(node.key, node.computed), node.value),
      "AssignmentExpression[left.type='MemberExpression']": (node) => check(node, memberName(node.left), node.right),
      "CallExpression[callee.type='MemberExpression']"({ callee, arguments: args }) {
        const name = calledName(callee);
        if (KEYED_WRITES.has(name)) checkKey(args[1], args[2]);
        if (name !== "Object.fromEntries") return;
        for (const pair of unwrap(args[0])?.elements ?? []) checkKey(...(unwrap(pair)?.elements ?? []));
      },
    };
  },
};
