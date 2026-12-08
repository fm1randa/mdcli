declare const recordName: unique symbol;

/**
 * The `nome` of an Account, Category or Tag: the name the registry gives a record (#409). The mark is
 * optional, so a fixture or a payload still writes a plain string, and it travels with the value: a
 * property, a Map value or a spread copy of the name keeps the type. `local/no-registry-name-resolution`
 * follows it and refuses it as a comparison operand, the target of a string method or a key of a Map,
 * a Set or an object, outside src/lib/reference.ts, so a name is shown and never used to find a record.
 */
export type RecordName = string & { readonly [recordName]?: 'RecordName' };
