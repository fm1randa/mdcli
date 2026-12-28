// The one import-path resolver of the local rules: two spellings of a path name the same module (#390).
import path from "node:path";

/** The repository-relative module a specifier names, without its extension; bare specifiers stay as written. */
export function importTarget(context, specifier) {
  if (!specifier.startsWith(".")) return specifier.replace(/\.[cm]?[jt]s$/, "");
  const from = path.relative(context.cwd, path.dirname(context.filename));
  return path.posix.normalize(path.posix.join(from.split(path.sep).join("/"), specifier)).replace(/\.[cm]?[jt]s$/, "");
}
