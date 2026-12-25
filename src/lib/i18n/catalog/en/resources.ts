import type { ptBRResources as SectionType } from '../pt-BR/resources.js';

/** Categories, tags, cards, sync and aliases, in English. Typed by the pt-BR section, so a missing key fails typecheck. */

export const enResources: typeof SectionType = {
  // --- Categories ----------------------------------------------------------------
  categoriesManageDescription: () => 'Manage categories',
  categoriesListDescription: () => 'List all categories',
  categoriesListTypeOption: () => 'Show only one type: expense, income, or transfer',
  categoriesActiveOnlyOption: () => 'Show only active categories',
  categoriesHeader: (count) => `Categories (${count})`,
  categoriesCreateDescription: () => 'Create a category or, with --parent, a subcategory',
  categoriesCreateNameOption: () => 'Category name',
  categoriesCreateTypeOption: () => 'expense or income (inherited from --parent when omitted)',
  categoriesCreateParentOption: () => 'Parent category (ID, alias, or name)',
  categoriesUpdateDescription: () => 'Update a category (only the fields you pass are changed)',
  categoriesUpdateNameOption: () => 'New category name',
  categoriesUpdateParentOption: () => 'New parent category (ID, alias, or name), the web\'s "Subcategoria de"; asks for confirmation',
  categoriesUpdateNoParentOption: () => 'Take it out of its parent, making it a top-level category; asks for confirmation',
  categoriesUpdateYesOption: () => 'Skip the confirmation of a parent change',
  categoriesUpdateActiveOption: () => 'Mark the category as active',
  categoriesUpdateInactiveOption: () => 'Mark the category as inactive (archive)',
  categoriesDeleteDescription: () => 'Delete a category, moving its entries to another category',
  categoriesDeleteMoveToOption: () => 'Category (ID, alias, or name) that receives the entries',
  categoryCreated: (name) => `Category "${name}" created successfully!`,
  categoryUpdated: (name) => `Category "${name}" updated successfully!`,
  categoryDeleted: (id, destination) => `Category ${id} deleted; its entries now belong to "${destination}".`,
  errorInvalidCategoryId: () => 'Invalid category ID. Must be a number.',
  errorCategoryIdNotFound: (id) => `Category ${id} not found.`,
  errorInvalidCategoryType: (value) => `Invalid type "${value}". Use expense, income, or transfer.`,
  errorInvalidCategoryTypeParent: (value) => `Invalid type "${value}". Use expense or income.`,
  errorCategoryTypeRequired: () =>
    'Use --type (expense or income) for a top-level category, or --parent for a subcategory.',
  errorTransferCategorySubcategory: () => 'Transfer categories cannot have subcategories.',
  errorCategoryTypeMismatch: () => "--type doesn't match the parent category's type.",
  errorCategoryTypeUndetermined: () => 'Could not determine the category type.',
  errorCategoryNoChanges: () => 'No changes specified. Use --name, --parent, --no-parent, --active or --inactive.',
  errorCategoryMoveRequiresYes: () => 'Changing the parent category with --json requires --yes.',
  errorCategoryParentSelf: () => "A category can't be its own subcategory.",
  errorCategoryParentHasChildren: (name) =>
    `Category "${name}" has subcategories, so it can't become a subcategory, as in the web app. Move its subcategories first.`,
  errorCategoryParentIsChild: (name) =>
    `Category "${name}" is already a subcategory, so it can't be a parent, as in the web app.`,
  errorCategoryParentType: (name) => `The parent category must be the same type as "${name}".`,
  confirmCategoryMove: (name, id, parent, parentId) =>
    `Move category "${name}" (${id}) under "${parent}" (${parentId})? Its entries and goals stay on it, but reports and the budget will group it under "${parent}". If "${parent}" has a goal, it must cover the sum of its subcategories' goals. (y/N) `,
  confirmCategoryDetach: (name, id) =>
    `Take category "${name}" (${id}) out of its parent? Its entries and goals stay on it, but reports and the budget will stop grouping it under the parent. (y/N) `,
  categoryUpdateCancelled: () => 'Update cancelled. Nothing was saved.',
  errorCategorySystemEdit: (name) => `Category "${name}" can't be edited (system category).`,
  errorCategorySystemDelete: (name) => `Category "${name}" can't be deleted (system category).`,
  errorCategoryHasChildren: (name) => `Category "${name}" has subcategories. Delete or move them first.`,
  errorMoveToSameCategory: () => '--move-to must be a different category.',
  errorMoveToSameType: (name) => `--move-to must be the same type as "${name}".`,
  confirmDeleteCategory: (name, id, destination) =>
    `Delete category "${name}" (${id}) and move its entries to "${destination}"? (y/N) `,

  // --- Rules ---------------------------------------------------------------------
  rulesDescription: () => 'Fill rules',
  rulesUpdateDescription: () =>
    'Update a fill rule: the CLI reads it, changes only the fields you pass and sends the whole rule back, as the web does',
  rulesUpdateAccountOption: () => 'Account ID, alias, or exact name (case-insensitive); drops the plastic unless it belongs to that card',
  rulesUpdateKeywordOption: () => 'A keyword; repeat it to give several. Replaces every keyword of the rule; no commas',
  rulesUpdateActiveOption: () => 'Enable the rule',
  rulesUpdateInactiveOption: () => 'Disable the rule',
  ruleUpdated: (description, id) => `Fill rule "${description}" (${id}) updated.`,
  warningRuleKeywordHidden: (keyword) =>
    `The keyword "${keyword}" is the same as the rule description: it was saved, as in the web, but the keyword list does not show it (rules list and --json).`,
  errorInvalidRuleId: () => 'Invalid rule ID. Must be a number.',
  errorRuleNotFound: (id) => `Fill rule ${id} not found. See: mdcli rules list`,
  errorRuleNoChanges: () => 'No changes specified. Use --account, --keyword, --active or --inactive.',
  errorRuleKeywordComma: (keyword) => `The keyword "${keyword}" has a comma: the web keeps the keywords comma separated. Pass each one with its own --keyword.`,
  errorRuleKeywordEmpty: () => 'A keyword cannot be empty.',
  errorRuleKeywordsTooLong: (limit) => `The keywords together must stay under ${limit} characters, as in the web.`,
  rulesListDescription: () => 'List the fill rules, in the web order: expense, income, transfer and inactive',
  rulesHeader: (count) => `Fill rules (${count})`,
  labelKeywords: () => 'Keywords',

  // --- Usage settings ------------------------------------------------------------
  settingsDescription: () => "The account's usage settings (read only), as the web keeps them",
  settingsHeader: (count) => `Usage settings (${count})`,
  labelSetting: () => 'Setting',
  errorUsageSettingsShape: () => 'The session did not carry the usage settings (usuario.conta.config) as an object.',

  // --- Deletion password ("Senha para exclusão de cadastros") ---------------------
  deletePasswordPrompt: () => 'Meu Dinheiro password (required to delete records): ',
  errorDeletePasswordMissing: () => 'The "Senha para exclusão de cadastros" setting is on: enter the password to delete.',
  errorDeletePasswordInvalid: () => 'Invalid password. Nothing was deleted.',

  // --- Tags ----------------------------------------------------------------------
  tagsManageDescription: () => 'Manage tags',
  tagsListDescription: () => 'List all tags',
  tagsActiveOnlyOption: () => 'Show only active tags',
  tagsHeader: (count) => `Tags (${count})`,
  tagsCreateDescription: () => 'Create a new tag',
  tagsCreateNameOption: () => 'Tag name',
  tagsCreateColorOption: () => 'Tag color as a hex code (e.g. #FF0000), defaults to gray',
  tagsUpdateDescription: () => 'Update a tag (only the fields you pass are changed)',
  tagsUpdateNameOption: () => 'New tag name',
  tagsUpdateColorOption: () => 'New tag color as a hex code (e.g. #FF0000)',
  tagsUpdateActiveOption: () => 'Mark the tag as active',
  tagsUpdateInactiveOption: () => 'Mark the tag as inactive (archive)',
  tagsDeleteDescription: () => 'Delete a tag',
  tagCreated: (name) => `Tag "${name}" created successfully!`,
  tagUpdated: (name) => `Tag "${name}" updated successfully!`,
  tagDeleted: (id) => `Tag ${id} deleted successfully!`,
  errorInvalidTagId: () => 'Invalid tag ID. Must be a number.',
  errorTagNotFound: (id) => `Tag ${id} not found.`,
  errorTagNoChanges: () => 'No changes specified. Use --name, --color, --active or --inactive.',
  errorInvalidColor: () => 'Invalid color. Use a 6-digit hex code, e.g. #FF0000.',
  confirmDeleteTag: (name, id) => `Are you sure you want to delete tag "${name}" (${id})? (y/N) `,

  // --- Cards ---------------------------------------------------------------------
  cardsManageDescription: () => 'Manage credit cards',
  cardsListDescription: () => 'List all credit cards',
  cardsActiveOnlyOption: () => 'Show only active credit cards',
  cardsNextDue: () => 'Next Due',
  cardsHeader: (count) => `Credit Cards (${count})`,
  cardsInvoiceDescription: () => 'Show credit card invoice entries',
  cardsAccountOption: () => 'Card ID, alias, or exact name (case-insensitive)',
  cardsInvoiceMonthOption: () =>
    "Invoice month, due on the card's due day (default: current/next invoice)",
  cardsInvoiceJsonOption: () => 'Output as JSON (an array of items)',
  cardsInvoiceSummaryOption: () =>
    'Only the invoice summary; with --json, print { invoice, entries } instead of the array',
  cardsFutureDescription: () => 'Show future installments for credit card',
  cardsInvoiceHeader: (name, dueDate, count, total) =>
    `Invoice for ${name} - ${dueDate} (${count} entries) | Total: ${total}`,
  cardsFutureHeader: (name, count, total) =>
    `Future Installments for ${name} (${count} items) | Total: ${total}`,
  cardsInvoiceCloseDescription: () =>
    "Close the card's current invoice (proximoVencimento), like the web's \"Fechar fatura\", and schedule its payment",
  cardsInvoiceCloseFromOption: () => "Account that pays the invoice (default: the card's payment account)",
  cardsInvoiceCloseDateOption: () => "Payment date (default: the invoice's due date)",
  cardsInvoiceCloseNoPaymentOption: () => 'Close without scheduling a payment (amount 0)',
  cardsInvoiceReopenDescription: () =>
    'Reopen a closed invoice, like the web\'s "Reabrir fatura" (default: the last closed one; use --month)',
  cardsInvoiceDryRunOption: () => 'Show what would be written without writing. Only reads the API and does not prompt',
  cardsInvoiceSkipConfirmationOption: () => 'Do not prompt for confirmation (required with --json)',
  invoiceClosePlan: (name, id, due, amount, from, date) =>
    `Close the invoice of ${name} (${id}) due ${due} and schedule its ${amount} payment from account ${from} on ${date}`,
  invoiceClosePlanNoPayment: (name, id, due) => `Close the invoice of ${name} (${id}) due ${due}, without scheduling a payment`,
  invoiceReopenPlan: (name, id, due) => `Reopen the invoice of ${name} (${id}) due ${due}`,
  invoiceDryRun: (plan) => `Dry run, nothing written: ${plan}.`,
  confirmInvoiceWrite: (plan) => `${plan}? (y/N) `,
  invoiceWriteCancelled: () => 'Write cancelled.',
  invoiceCloseDone: (name, due) => `Invoice of ${name} due ${due} closed`,
  invoiceReopenDone: (name, due) => `Invoice of ${name} due ${due} reopened`,
  errorInvoiceCloseMonth: () => "Closing applies only to the card's current invoice, like the web: drop --month.",
  errorInvoiceCloseNoPayingAccount: (id) => `Card ${id} has no payment account: name the account that pays the invoice with --from.`,
  errorInvoiceClosePaidByCard: (id) => `Account ${id} is a credit card and cannot pay the invoice.`,
  errorInvoiceAlreadyClosed: (name, due) => `The invoice of ${name} due ${due} is already closed.`,
  errorInvoiceNotClosed: (name, due) => `The invoice of ${name} due ${due} is not closed.`,
  errorInvoiceWriteJsonNeedsSkip: () => '--json does not prompt. Use --dry-run or --dangerously-skip-confirmation.',
  errorNotCreditCard: (id) => `Account ${id} is not a credit card`,

  // --- Sync ----------------------------------------------------------------------
  syncManageDescription: () => 'List connections and request a Sync',
  syncListDescription: () => 'List connections and the accounts linked to each one',
  syncRunDescription: () =>
    'Request a Sync for the Connection that contains an Account, or for every Connection',
  syncRunAccountArgument: () => 'Account Identifier (id, alias, or exact name), or "all"',
  syncRunYesOption: () => 'Skip the confirmation prompt',
  syncRunJsonOption: () => 'Output as JSON (requires --yes)',
  syncRunTimeoutOption: () => 'Seconds to wait for a final status after the Sync; 0 does not wait',
  syncConnectionColumn: () => 'Connection',
  syncConnectionAccountColumn: () => 'Connection account',
  syncLastUpdateColumn: () => 'Last update',
  syncSuspended: () => 'Sync suspended (cannot load transactions)',
  syncFinishedWithIssues: (statuses) =>
    `Sync finished with problems: ${statuses}. The statement may be incomplete.`,
  importWarnConnectionOutdated: (id) => `Connection ${id} is OUTDATED; the statement may be incomplete.`,
  importWarnConnectionNotToday: (id, when) =>
    `Connection ${id} was not updated today (last update ${when}); the statement may be missing recent transactions.`,
  importWarnConnectionExecution: (id, execution) =>
    `Connection ${id} last synced with ${execution}; the statement may be incomplete.`,
  importWarnCannotLoadTransactions: (id) =>
    `Connection ${id} cannot load transactions for this account (sync suspended); the statement may be incomplete.`,
  syncSeemsStuck: (id, since, next) =>
    `Connection ${id} seems stuck in UPDATING: no Sync has finished since ${since}, and no action is available while it syncs${next === null ? '' : `; next automatic attempt: ${next}`}.`,
  syncAlreadyUpdating: (ids) =>
    `No Sync requested for a connection that is already UPDATING: ${ids}. Run sync list to follow it.`,
  syncNoAccount: () => 'No account',
  syncConnectionsHeader: (count) => `Connections (${count})`,
  syncConfirmationOne: (id) =>
    `Request a Sync for connection ${id}? Each connector accepts at most 3 Syncs per day. (y/N) `,
  syncConfirmationMany: (ids) =>
    `Request a Sync for connections ${ids}? Each connector accepts at most 3 Syncs per day. (y/N) `,
  errorSyncRequiresYes: () => 'sync run --json requires --yes',
  syncNoConnections: () => 'No connections to sync.',
  syncCancelled: () => 'Sync cancelled.',
  syncNone: () => 'none',
  syncAlreadyUpdated: (reason, done) => `${reason} Already updated: ${done}.`,
  syncUpdatingOne: (id) => `Connection ${id} is UPDATING. Run sync list again to see the result.`,
  syncUpdatingMany: (ids) =>
    `Connections ${ids} are UPDATING. Run sync list again to see the result.`,
  errorSyncTimeoutInvalid: (value) =>
    `Invalid timeout "${value}": use a whole number of seconds, 0 or more.`,
  syncWaitingOne: (id, seconds) => `Waiting up to ${seconds}s for connection ${id} to finish the Sync...`,
  syncWaitingMany: (ids, seconds) => `Waiting up to ${seconds}s for connections ${ids} to finish the Sync...`,
  syncStillUpdatingOne: (id, seconds) => `Still UPDATING after ${seconds}s: connection ${id}.`,
  syncStillUpdatingMany: (ids, seconds) => `Still UPDATING after ${seconds}s: connections ${ids}.`,
  syncFinishedOne: (id, status) => `Sync finished: connection ${id} ${status}.`,
  syncFinishedMany: (statuses) => `Sync finished: ${statuses}.`,
  syncNeedsActionOne: (id, status) =>
    `Connection ${id} needs action: ${status}. Run sync list again to see the result.`,
  syncNeedsActionMany: (statuses) =>
    `Connections need action: ${statuses}. Run sync list again to see the result.`,
  syncFailedOne: (id, status) =>
    `Sync failed for connection ${id}: ${status}. Run sync list again to see the result.`,
  syncFailedMany: (statuses) =>
    `Sync failed: ${statuses}. Run sync list again to see the result.`,
  syncTimedOutOne: (id, seconds) =>
    `Connection ${id} is still UPDATING after ${seconds}s; no final status. Run sync list again to see the result.`,
  syncTimedOutMany: (ids, seconds) =>
    `Connections ${ids} are still UPDATING after ${seconds}s; no final status. Run sync list again to see the result.`,
  errorConnectionsPayload: () => 'GET /v1/integracao/connections did not return a list of connections',
  errorConnectionMissingId: (id) =>
    `Account ${id} is linked to a connection that did not include its id.`,
  errorAccountWithoutConnection: (id) => `Account ${id} is not linked to any connection.`,
  errorAccountMultipleConnections: (id, connections) =>
    `Account ${id} is linked to more than one connection (${connections}).`,
  errorAccountLinkedTwice: (id, connectionId, accounts) =>
    `Account ${id} is linked twice on connection ${connectionId} (${accounts}).`,

  // --- Aliases -------------------------------------------------------------------
  aliasEntityAccount: () => 'account',
  aliasEntityCategory: () => 'category',
  aliasEntityTag: () => 'tag',
  aliasManageDescription: (entity) => `Manage ${entity} aliases`,
  aliasAddDescription: (entity) => `Add an alias for ${entity === 'account' ? 'an' : 'a'} ${entity}`,
  aliasListDescription: (entity) => `List all ${entity} aliases`,
  aliasRemoveDescription: (entity) => `Remove a ${entity} alias`,
  aliasUpdateDescription: (entity) => `Update a ${entity} alias`,
  aliasIdOption: (entity) => `${entity.charAt(0).toUpperCase()}${entity.slice(1)} ID`,
  aliasNameOption: () => 'Alias name',
  aliasNewNameOption: () => 'New alias name',
  aliasListHeader: (entity, count) =>
    `${entity.charAt(0).toUpperCase()}${entity.slice(1)} Aliases (${count})`,
  aliasColumn: () => 'Alias',
  aliasNone: () => 'No aliases defined',
  aliasAdded: (name, entity, id) => `Alias "${name}" added for ${entity} ${id}`,
  aliasUpdated: (name, entity, id) => `Alias updated to "${name}" for ${entity} ${id}`,
  aliasRemoved: () => 'Alias removed',
  errorInvalidAliasId: () => 'Invalid ID. Must be a number.',
  errorAliasExists: (name) => `Alias "${name}" already exists`,
  errorAliasIdExists: (id, name) => `ID ${id} already has alias "${name}"`,
  errorAliasNotFoundForId: (id) => `No alias found for ID ${id}`,
  errorAliasNotFound: (identifier) => `No alias found for "${identifier}"`,
  errorAliasIdOrName: () => 'Either --id or --name is required',
  errorAliasAddFailed: () => 'Failed to add alias',
  errorAliasRemoveFailed: () => 'Failed to remove alias',
  errorAliasUpdateFailed: () => 'Failed to update alias',
};
