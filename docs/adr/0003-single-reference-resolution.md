# 0003: One reference resolution against the live registry

**Status**: accepted (#393). Supersedes the Name cache of [0001](0001-name-identifier-resolution.md); its order (ID, then Alias, then name) stands.

Every Account, Category and Tag the user names on a flag or in an import plan resolves through `src/lib/reference.ts`, against the registry the API returns for that command. One rule covers every registry: an ID or Alias the list lacks is unknown; a name prefers the active records, and several active namesakes are ambiguous; a write refuses an inactive record (the web app's selectors list only `status !== false`), a read accepts it. Each refusal has one message that names the listing command.

**Why the cache went**

- The cache held one `nome → id` per name, so it could not see a name with two owners, nor a record's status. Every write already read the live catalog to check status (categories and tags since #77, #172, #382), so the cache only answered reads, with a 30-day-old map that could point at a deleted record (the obsolete-cache cases of #172).
- Each registry grew its own resolver around the cache (`resolveId`, `resolveCategoryReference`, `resolveTagReference`, the account helpers), and the edge cases were fixed one registry at a time (#369, #371, #378, #382). One resolver over the live list closes the class.
- The extra request is small: most commands that name an Account already read the account list (entries list, create, the card and import commands).

**Considered Options**

- *Keep the cache for reads* — rejected: two sources for the same answer is how the copies drifted.
- *Keep numeric IDs offline* — rejected: an unknown ID then reached the API (or became a warning on `entries create`), unlike an unknown name.

**Consequences**

- Naming a record costs one GET of its registry per command; a numeric ID too.
- An ID the registry does not list is refused before any write, on every command (it used to go to the API on `entries create`/`update -c` and on the filters).
- `local/no-registry-name-resolution` accepts a record's `nome` outside the owner only when it is shown, stored or sorted, and no `getAliases` import outside it.
- A `nameCache` left in an older config file is ignored and dropped on the next save.
