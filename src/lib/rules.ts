import { fetchAccounts, fetchCategories, fetchPlastics, fetchRules, fetchTags } from './api.js';
import { t } from './i18n/index.js';
import type { ReadPlastic } from './api/registry-contract.js';
import { knownOrFail, UNKNOWN, UnknownValue, whenKnown, type Decoded } from './unknown-value.js';
import type { NormalizedRule, Rule } from '../types/index.js';

const RULE_TYPES = { d: 'expense', r: 'income', t: 'transfer' } as const;

/**
 * The web app's rule list (regras.component, mdb.js) shows one tab per type,
 * d, r and t, then a tab with every inactive rule; each tab sorted by
 * descricao. The CLI lists them in that order.
 */
const TAB_ORDER = ['d', 'r', 't', 'inactive'] as const;

/** The place of the rule's tab; a rule whose status or type is unknown goes after every tab. */
function tabOrder({ status, tipoLancamento }: Decoded<Rule>): number {
  const tab = whenKnown(status, (active) => (active ? tipoLancamento : 'inactive'));
  return tab instanceof UnknownValue ? TAB_ORDER.length : TAB_ORDER.indexOf(tab);
}

function compareRules(a: Decoded<Rule>, b: Decoded<Rule>): number {
  return tabOrder(a) - tabOrder(b) || String(a.descricao).localeCompare(String(b.descricao));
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
export function moveRule(rule: Rule, accountId: number, plastics: readonly ReadPlastic[]): Rule {
  if (rule.plastico == null) return { ...rule, conta: accountId };
  const plastic = plastics.find((p) => p.id === rule.plastico);
  return { ...rule, conta: accountId, plastico: plastic !== undefined && knownOrFail(plastic.conta) === accountId ? rule.plastico : null };
}

interface RuleNames {
  accounts: Map<number, string>;
  categories: Map<number, string>;
  tags: Map<number, string>;
  plastics: Map<number, string>;
}

/** A record a rule points to; its name is undefined when the registry no longer has it. */
export interface NamedId {
  id: number;
  name: string | undefined;
}

/** The records a rule points to, each ID and its name as one value: unknown together, or not at all. */
interface RuleRefs {
  category: NamedId | null;
  account: NamedId | null;
  destination: NamedId | null;
  plastic: NamedId | null;
}

function refTo(map: Map<number, string>, id: number | null | UnknownValue): NamedId | null | UnknownValue {
  return whenKnown(id, (known) => (known === null ? null : { id: known, name: map.get(known) }));
}

function ruleRefs(rule: Decoded<Rule>, names: RuleNames): Decoded<RuleRefs> {
  return {
    category: refTo(names.categories, rule.categoria),
    account: refTo(names.accounts, rule.conta),
    destination: refTo(names.accounts, rule.contaDestino ?? null),
    plastic: refTo(names.plastics, rule.plastico ?? null),
  };
}

const idOf = (ref: NamedId | null | UnknownValue): number | null | UnknownValue => whenKnown(ref, (known) => known?.id ?? null);
const nameOf = (ref: NamedId | null | UnknownValue): string | null | UnknownValue => whenKnown(ref, (known) => known?.name ?? null);

function normalizeRule(rule: Rule, names: RuleNames): NormalizedRule;
function normalizeRule(rule: Decoded<Rule>, names: RuleNames): Decoded<NormalizedRule>;
function normalizeRule(rule: Decoded<Rule>, names: RuleNames): Decoded<NormalizedRule> {
  const { nome, descricao } = rule;
  const { category, account, destination, plastic } = ruleRefs(rule, names);
  const tagIds = rule.tags;
  return {
    id: rule.id,
    description: descricao,
    keywords: nome instanceof UnknownValue || descricao instanceof UnknownValue ? UNKNOWN : keywordsOf({ nome, descricao }),
    type: whenKnown(rule.tipoLancamento, (type) => RULE_TYPES[type]),
    active: rule.status,
    importDescription: rule.descricaoImportacao,
    categoryId: idOf(category),
    categoryName: nameOf(category),
    accountId: idOf(account),
    accountName: nameOf(account),
    destinationAccountId: idOf(destination),
    destinationAccountName: nameOf(destination),
    plasticId: idOf(plastic),
    plasticName: nameOf(plastic),
    tagIds,
    tagNames: whenKnown(tagIds, (ids) => ids.map((id) => names.tags.get(id) ?? String(id))),
  };
}

/** The names of the categories, accounts, plastics and tags in `rules`, reading only the registries they use. */
async function loadRuleNames(rules: Decoded<Rule>[]): Promise<RuleNames> {
  const [accounts, categories, tags, plastics] = await Promise.all([
    fetchAccounts(),
    fetchCategories(),
    rules.some((rule) => !(rule.tags instanceof UnknownValue) && rule.tags.length > 0) ? fetchTags() : Promise.resolve([]),
    rules.some((rule) => typeof rule.plastico === 'number') ? fetchPlastics() : Promise.resolve([]),
  ]);
  return {
    accounts: new Map(accounts.items.map((a) => [a.id, a.nome])),
    categories: new Map(categories.items.map((c) => [c.id, c.nome])),
    tags: new Map(tags.map((tag) => [tag.id, tag.nome])),
    plastics: new Map(plastics.map((plastic) => [plastic.id, plastic.nome])),
  };
}

/** A rule as `--json` prints it, and the records it points to for the table. */
export interface ListedRule {
  rule: Decoded<NormalizedRule>;
  refs: Decoded<RuleRefs>;
}

/** Every fill rule in the web app's order, with its category, accounts, plastic and tags named. */
export async function loadRules(): Promise<ListedRule[]> {
  const rules = (await fetchRules()).sort(compareRules);
  const names = await loadRuleNames(rules);
  return rules.map((rule) => ({ rule: normalizeRule(rule, names), refs: ruleRefs(rule, names) }));
}

/** One rule, named as `rules list` names it. */
export async function describeRule(rule: Rule): Promise<NormalizedRule> {
  return normalizeRule(rule, await loadRuleNames([rule]));
}
