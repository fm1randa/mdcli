import { fetchAccounts, fetchCategories, fetchPlastics, fetchRules, fetchTags } from './api.js';
import { t } from './i18n/index.js';
import type { CardPlastic, NormalizedRule, Rule } from '../types/index.js';

const RULE_TYPES = { d: 'expense', r: 'income', t: 'transfer' } as const;

/**
 * The web app's rule list (regras.component, mdb.js) shows one tab per type,
 * d, r and t, then a tab with every inactive rule; each tab sorted by
 * descricao. The CLI lists them in that order.
 */
const TAB_ORDER = ['d', 'r', 't', 'inactive'] as const;

function tabOf(rule: Rule): (typeof TAB_ORDER)[number] {
  return rule.status ? rule.tipoLancamento : 'inactive';
}

function compareRules(a: Rule, b: Rule): number {
  const byTab = TAB_ORDER.indexOf(tabOf(a)) - TAB_ORDER.indexOf(tabOf(b));
  return byTab !== 0 ? byTab : a.descricao.localeCompare(b.descricao);
}

/** The web edit form refuses a nome of 1000 characters or more (validarKeywords, mdb.js). */
const NOME_LIMIT = 1000;

function splitNome(nome: string): string[] {
  return nome.split(/\s*,\s*/).filter((keyword) => keyword !== '');
}

/** nome without descricao, as the web app's rule list splits it into keyword chips. */
export function keywordsOf(rule: Pick<Rule, 'nome' | 'descricao'>): string[] {
  return splitNome(rule.nome).filter((keyword) => keyword !== rule.descricao);
}

/** Whether nome holds a keyword equal to descricao, which the web saves but keywordsOf leaves out (JAR-037). */
export function hasHiddenKeyword(rule: Pick<Rule, 'nome' | 'descricao'>): boolean {
  return splitNome(rule.nome).includes(rule.descricao);
}

/**
 * nome as the web edit form saves it: the keywords joined by a comma, no spaces (mdb.js, `m`). A comma
 * inside a keyword would split it into two on the next read, so it is refused, as is an empty one.
 */
export function keywordsNome(keywords: string[]): string {
  const trimmed = keywords.map((keyword) => keyword.trim());
  for (const keyword of trimmed) {
    if (keyword === '') throw new Error(t('errorRuleKeywordEmpty'));
    if (keyword.includes(',')) throw new Error(t('errorRuleKeywordComma', keyword));
  }
  const nome = trimmed.join(',');
  if (nome.length >= NOME_LIMIT) throw new Error(t('errorRuleKeywordsTooLong', NOME_LIMIT));
  return nome;
}

/**
 * `rule` moved to an account. The web edit form drops the plastic when the account is not the card the
 * plastic belongs to (mdb.js, the `vm.regra.conta` watch and `ok`).
 */
export function moveRule(rule: Rule, accountId: number, plastics: CardPlastic[]): Rule {
  if (rule.plastico == null) return { ...rule, conta: accountId };
  const plastic = plastics.find((p) => p.id === rule.plastico);
  return { ...rule, conta: accountId, plastico: plastic?.conta === accountId ? rule.plastico : null };
}

interface RuleNames {
  accounts: Map<number, string>;
  categories: Map<number, string>;
  tags: Map<number, string>;
  plastics: Map<number, string>;
}

function nameOf(map: Map<number, string>, id: number | null): string | null {
  return id === null ? null : map.get(id) ?? null;
}

function normalizeRule(rule: Rule, names: RuleNames): NormalizedRule {
  const categoryId = rule.categoria;
  const accountId = rule.conta;
  const destinationAccountId = rule.contaDestino ?? null;
  const plasticId = rule.plastico ?? null;
  const tagIds = rule.tags;
  return {
    id: rule.id,
    description: rule.descricao,
    keywords: keywordsOf(rule),
    type: RULE_TYPES[rule.tipoLancamento],
    active: rule.status,
    importDescription: rule.descricaoImportacao,
    categoryId,
    categoryName: nameOf(names.categories, categoryId),
    accountId,
    accountName: nameOf(names.accounts, accountId),
    destinationAccountId,
    destinationAccountName: nameOf(names.accounts, destinationAccountId),
    plasticId,
    plasticName: nameOf(names.plastics, plasticId),
    tagIds,
    tagNames: tagIds.map((id) => names.tags.get(id) ?? String(id)),
  };
}

/** The names of the categories, accounts, plastics and tags in `rules`, reading only the registries they use. */
async function loadRuleNames(rules: Rule[]): Promise<RuleNames> {
  const [accounts, categories, tags, plastics] = await Promise.all([
    fetchAccounts(),
    fetchCategories(),
    rules.some((rule) => rule.tags.length > 0) ? fetchTags() : Promise.resolve([]),
    rules.some((rule) => rule.plastico != null) ? fetchPlastics() : Promise.resolve([]),
  ]);
  return {
    accounts: new Map(accounts.items.map((a) => [a.id, a.nome])),
    categories: new Map(categories.items.map((c) => [c.id, c.nome])),
    tags: new Map(tags.map((tag) => [tag.id, tag.nome])),
    plastics: new Map(plastics.map((plastic) => [plastic.id, plastic.nome])),
  };
}

/** Every fill rule in the web app's order, with its category, accounts, plastic and tags named. */
export async function loadRules(): Promise<NormalizedRule[]> {
  const rules = (await fetchRules()).slice().sort(compareRules);
  const names = await loadRuleNames(rules);
  return rules.map((rule) => normalizeRule(rule, names));
}

/** One rule, named as `rules list` names it. */
export async function describeRule(rule: Rule): Promise<NormalizedRule> {
  return normalizeRule(rule, await loadRuleNames([rule]));
}
