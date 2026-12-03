// The API client owns every write (#326, #354): outside src/lib/api.ts and
// src/lib/api/**, code calls a named function the client exports, never
// apiPost, apiPut, apiDelete or request. The ban used to be a regex over the
// import path, so `'../lib/api/../api/request.js'` reached the raw writers
// through a path the regex did not spell (#390). The rule resolves the path
// against the importing file first, then names what is accepted: from
// src/lib/api.ts, named imports and re-exports of anything but a raw writer;
// from src/lib/api/request.ts, only types. A namespace import of the core or
// `export *` of either module would hand every writer on, so it fails too.
import path from "node:path";

const RAW_WRITERS = new Set(["apiPost", "apiPut", "apiDelete", "request"]);
const FACADE = "src/lib/api";
const CORE = "src/lib/api/request";

/** The repository-relative module a specifier names, without its extension; bare specifiers stay as written. */
function resolve(context, specifier) {
  if (!specifier.startsWith(".")) return specifier.replace(/\.[cm]?[jt]s$/, "");
  const from = path.relative(context.cwd, path.dirname(context.filename));
  return path.posix.normalize(path.posix.join(from.split(path.sep).join("/"), specifier)).replace(/\.[cm]?[jt]s$/, "");
}

/** FACADE, CORE, or undefined for any other module. */
function clientModule(context, specifier) {
  const target = resolve(context, specifier);
  if (target === CORE || target.endsWith(`/lib/api/request`) || target === "lib/api/request") return CORE;
  if (target === FACADE || target.endsWith(`/lib/api`) || target === "lib/api") return FACADE;
  return undefined;
}

const nameOf = (node) => (node.type === "Identifier" ? node.name : node.value);

/** The client itself imports its raw writers; the rule checks everything else. */
function insideClient(context) {
  const file = path.relative(context.cwd, context.filename).split(path.sep).join("/");
  return file === "src/lib/api.ts" || file.startsWith("src/lib/api/");
}

export default {
  meta: {
    type: "problem",
    docs: { description: "Outside the API client, import named client functions from src/lib/api.ts, never a raw writer (#326, #354, #390)" },
    messages: {
      rawWriter:
        "Call the API's write functions only inside src/lib/api/**: add a named function for the endpoint to its resource module there (e.g. saveBudgetGoals in src/lib/api/budget.ts), export it from src/lib/api.ts, and call that instead. Outside the client, src/lib/api/request.ts (apiPost, apiPut, apiDelete, request) is not imported at all, whatever path names it ({{target}}).",
    },
    schema: [],
  },
  create(context) {
    if (insideClient(context)) return {};
    const report = (node, target) => context.report({ node, messageId: "rawWriter", data: { target } });
    const typeOnly = (declaration, specifier) =>
      declaration.importKind === "type" || declaration.exportKind === "type" || specifier.importKind === "type" || specifier.exportKind === "type";

    function check(declaration, specifiers) {
      if (typeof declaration.source?.value !== "string") return;
      const target = clientModule(context, declaration.source.value);
      if (target === undefined) return;
      for (const specifier of specifiers) {
        if (typeOnly(declaration, specifier)) continue;
        if (specifier.type === "ImportNamespaceSpecifier" || specifier.type === "ImportDefaultSpecifier") {
          // src/lib/api.ts exports no raw writer, so only the core's namespace hands one on.
          if (target === CORE) report(specifier, target);
          continue;
        }
        const imported = specifier.type === "ImportSpecifier" ? specifier.imported : specifier.local;
        if (target === CORE || RAW_WRITERS.has(nameOf(imported))) report(specifier, target);
      }
    }

    return {
      ImportDeclaration: (node) => check(node, node.specifiers),
      ExportNamedDeclaration: (node) => check(node, node.specifiers),
      ExportAllDeclaration(node) {
        if (node.exportKind === "type") return;
        const target = clientModule(context, node.source.value);
        if (target !== undefined) report(node, target);
      },
      ImportExpression(node) {
        if (node.source.type !== "Literal" || typeof node.source.value !== "string") return;
        const target = clientModule(context, node.source.value);
        if (target === CORE) report(node, target);
      },
    };
  },
};
