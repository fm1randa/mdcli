// The selectors eslint.config.js gives no-restricted-syntax. Flat config replaces a rule's options
// instead of merging them, so each block there spreads the lists it needs.
const USAGE_SETTINGS_FIX =
  "the web reads the usage settings only from the session state (usuario.conta.config, mdb.js 49687-49689) and never GETs /usuarios/configuracoes (#429); read them through usageSettingsOf or loadUsageSettings in src/lib/usage-settings.ts.";
/** Ways a src module could read the usage settings without src/lib/usage-settings.ts (#429). */
export const USAGE_SETTINGS_READS = [
  {
    // usuario.conta.config, usuario?.conta?.config, asRecord(user?.conta)?.config: a `config`
    // read whose object reads `conta`. Destructuring (`const { conta } = usuario`) is text only.
    selector: "MemberExpression[property.name='config']:has(MemberExpression[property.name='conta'])",
    message: `Read usuario.conta.config only in src/lib/usage-settings.ts: ${USAGE_SETTINGS_FIX}`,
  },
  {
    selector: ":matches(Literal[value=/\\/usuarios\\/configuracoes/], TemplateElement[value.raw=/\\/usuarios\\/configuracoes/])",
    message: `Do not call /usuarios/configuracoes: ${USAGE_SETTINGS_FIX}`,
  },
];

export const PAGE_SCRIPTS = "src/lib/browser-session/page-scripts.ts";
/** Playwright runs a function given to one of these inside the page (JAR-048). */
export const INLINE_PAGE_CODE = {
  selector: "CallExpression[callee.property.name=/^(evaluate|evaluateHandle|evaluateAll|addInitScript|waitForFunction)$/] > :function.arguments",
  message: `Name this function in ${PAGE_SCRIPTS} and pass it here: it runs inside the web page, where the rules and globals of the CLI do not apply.`,
};
/** What a page function cannot reach: Playwright sends only its own text. */
export const OUTSIDE_THE_PAGE = {
  selector: ":matches(ImportDeclaration[importKind!='type'], ImportExpression, Program > VariableDeclaration[declare!=true], ExportNamedDeclaration > VariableDeclaration)",
  message: "A page function is sent to the page as text, so this value does not exist there: keep what it needs inside the function.",
};

/** The reads of the API client that still name their answer's type unchecked. Only remove from this list. */
export const TYPED_READ_BACKLOG = [
  "fetchAccounts", "fetchBankTransactions", "fetchCardFuture", "fetchCategories", "fetchConnections", "fetchCurrencies", "fetchEntries",
  "fetchImportCandidates", "fetchInvoiceToShow", "fetchPlastics", "fetchSavingsGoals", "fetchTags",
];
/** A GET whose answer gets a type nothing checked: `request<T>`, or T inferred from where it goes (JAR-052). */
export const UNCHECKED_READS = {
  selector: `CallExpression[callee.name='request'][arguments.0.value='GET']:not([typeArguments.params.0.type='TSUnknownKeyword'], FunctionDeclaration[id.name=/^(${TYPED_READ_BACKLOG.join("|")})$/] *)`,
  message: "Ask for request<unknown>('GET', …) and decode the answer with a Contract (decodeOrFail or decodeToShow, src/lib/api/contract.ts): a write built from a field in another format saves a wrong value.",
};

const RAW_WRITER = "/^(apiPost|apiPut|apiDelete|request)$/";
const RAW_WRITER_FIX =
  "add a named function for the endpoint to the resource module in src/lib/api/ (e.g. saveBudgetGoals in src/lib/api/budget.ts), export it from src/lib/api.ts, and have the caller import that function instead.";
/** Ways a client module could pass apiPost, apiPut, apiDelete or request on instead of calling it. */
export const RAW_WRITER_LEAKS = [
  {
    // A value use: export { apiPost }, export { apiPost as postIt } (with or
    // without from), export default apiPost, { apiPost }, const x = apiPost,
    // a class field, an argument. Only a call, the import itself, a type
    // query, a non-computed key or member name with the same text, and the
    // exported name (its local is the one reported) pass.
    selector: `Identifier[name=${RAW_WRITER}]:not(CallExpression > Identifier.callee, ImportSpecifier > Identifier, TSTypeQuery > Identifier, MemberExpression[computed=false] > Identifier.property, ExportSpecifier > Identifier.exported, :matches(Property, PropertyDefinition, MethodDefinition, TSPropertySignature)[computed=false] > Identifier.key)`,
    message: `Call apiPost, apiPut, apiDelete or request only inside the API client, never pass, store or export it: ${RAW_WRITER_FIX}`,
  },
  {
    selector: `ImportSpecifier[imported.name=${RAW_WRITER}]:not([local.name=${RAW_WRITER}])`,
    message: `Import apiPost, apiPut, apiDelete or request under its own name, so the risk gate and the lint see every call: ${RAW_WRITER_FIX}`,
  },
  {
    selector: ":matches(ExportAllDeclaration, ImportDeclaration:has(ImportNamespaceSpecifier))[source.value=/(^|\\/)request(\\.[jt]s)?$/]",
    message: `Name what the client imports from src/lib/api/request.ts and never export * from it, so a raw writer cannot leave the client: ${RAW_WRITER_FIX}`,
  },
  {
    // The value check above reads names, not scopes, so in the client these
    // names always mean the imported writers.
    selector: `:matches(VariableDeclarator > Identifier.id, :function > Identifier.params, CatchClause > Identifier.param, :function > AssignmentPattern.params > Identifier.left)[name=${RAW_WRITER}]`,
    message: "Rename this binding: inside the API client apiPost, apiPut, apiDelete and request name the raw writers of src/lib/api/request.ts, which may only be imported and called.",
  },
];
