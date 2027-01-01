// The API client, split by resource under src/lib/api/. This module keeps the
// names every caller imports; the request core (auth, headers, the shared
// 401 refresh) lives in src/lib/api/request.ts.
export { normalizeCategories, normalizeAccount, normalizeAccounts, normalizeCard, normalizeTags, normalizeEntries, normalizeCardEntries, normalizeCardInstallments, isActiveAccount } from './normalize.js';
export { apiGet } from './api/request.js';
export { fetchCategories, fetchCategoryToUpdate, createCategory, updateCategory, deleteCategory, fetchAccounts, fetchAccountTypes, fetchAccountToUpdate, createAccount, updateAccount, deleteAccount, isCreditCard, fetchTags, createTag, updateTag, deleteTag, fetchPlastics } from './api/registry.js';
export { fetchWebConfig, loadSessionPreferences, fetchAccountBalances, fetchDefaultCurrency, fetchViewCurrency } from './api/session.js';
export { fetchFirstInvoice, fetchInvoiceToShow, fetchInvoiceItems, fetchInvoiceClosing, fetchInvoiceToImport, fetchInvoiceToClose, fetchInvoiceToReopen, fetchCardFuture, closeCardInvoice, reopenCardInvoice } from './api/cards.js';
export { fetchConnections, fetchBankTransactions, fetchImportDuplicates, fetchImportCandidates, suggestCategoriesWithAi, markBankTransactionsImported, conciliateBankTransactions, importBankTransactions, requestSync } from './api/bank-import.js';
export { fetchEntry, fetchRawEntry, fetchEntryToUpdate, fetchEntryToDelete, fetchAllEntries, createEntry, updateEntry, deleteEntry } from './api/entries.js';
export { fetchSavingsGoals, goalToCompute, fetchGoalEntries, fetchGoalBalance } from './api/savings-goals.js';
export { fetchBudgetGoals, saveBudgetGoals } from './api/budget.js';
export { fetchRules, fetchRuleToUpdate, updateRule } from './api/rules.js';
export { validatePassword } from './api/settings.js';
