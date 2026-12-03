// A cast checks nothing at runtime. AGENTS.md asked for avoidable casts to go
// only in text, and src/ and bin/ still carried 29 of them (#390), among them
// `(body as { conflitos?: unknown }).conflitos` where `'conflitos' in body`
// had already narrowed the type, and `const raw: unknown = JSON.parse(s); raw
// as Cfg`, which no-unchecked-parse did not see because the cast is not over
// the parse call. So the rule names what is accepted instead of the casts it
// saw: `as const`, which only freezes a literal. Every other `as T` or `<T>x`
// fails; a cast that has no checked replacement (a brand constructor, the API
// client's endpoint type, a value from the browser page) stays, with a
// disable comment that says why after `--`.

function isConst(annotation) {
  return (
    annotation.type === "TSTypeReference" &&
    annotation.typeName.type === "Identifier" &&
    annotation.typeName.name === "const"
  );
}

export default {
  meta: {
    type: "problem",
    docs: { description: "Accept only `as const`: every other type assertion is narrowed or declared instead (#390)" },
    messages: {
      cast:
        "Do not cast: `{{form}}` checks nothing at runtime. Narrow the value instead (`typeof`, `in`, `Array.isArray`, a type guard `(v): v is T`, or the readers in src/lib/payload.ts for unchecked data), declare the type on the binding, or build the value through its brand constructor. A cast with no checked replacement keeps an `eslint-disable-next-line local/no-type-assertion -- <why>`.",
    },
    schema: [],
  },
  create(context) {
    function check(node, form) {
      if (isConst(node.typeAnnotation)) return;
      context.report({ node, messageId: "cast", data: { form } });
    }
    return {
      TSAsExpression: (node) => check(node, "as"),
      TSTypeAssertion: (node) => check(node, "<T>"),
    };
  },
};
