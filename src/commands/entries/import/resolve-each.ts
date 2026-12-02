/** An identifier resolved, or why it is refused. */
export type Resolution<Value> = { value: Value } | { error: string };

/**
 * Each distinct identifier the items name (a category, a transfer Account, a tag), resolved once by
 * what is written, and one problem per item and identifier that `resolve` refuses, as `<item id>: <why>`,
 * in the order the items name them. A refused identifier is left out of `resolved`.
 */
export async function resolveEach<Item extends { id: string | null }, Value>(
  items: readonly Item[],
  inputsOf: (item: Item) => readonly string[],
  resolve: (input: string) => Promise<Resolution<Value>>,
): Promise<{ resolved: Map<string, Value>; problems: string[] }> {
  const resolved = new Map<string, Value>();
  const refused = new Map<string, string>();
  const problems: string[] = [];
  for (const item of items) {
    for (const input of inputsOf(item)) {
      if (!resolved.has(input) && !refused.has(input)) {
        const checked = await resolve(input);
        if ('error' in checked) refused.set(input, checked.error);
        else resolved.set(input, checked.value);
      }
      const error = refused.get(input);
      if (error !== undefined) problems.push(`${item.id}: ${error}`);
    }
  }
  return { resolved, problems };
}
