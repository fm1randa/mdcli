import { roundToCents } from '../utils/currency.js';
import { t } from './i18n/index.js';
import type { NormalizedEntry } from '../types/index.js';

interface SummaryFigures {
  count: number;
  income: number;
  expenses: number;
  net: number;
}

interface SummaryGroup {
  key: string;
  label: string;
}

interface SummaryRow extends SummaryGroup, SummaryFigures {}

/** A category's row: its figures include its subcategories, `own` only its own entries. */
interface CategoryRow extends SummaryRow {
  /** The parent category's key; null on a top-level category. */
  parent: string | null;
  own: SummaryFigures;
}

/**
 * Groups entries and totals them. Values are signed (expenses negative), so
 * income sums the positive values and expenses the negative ones.
 */
export function summarize<E extends Pick<NormalizedEntry, 'value'>>(
  entries: readonly E[],
  groupOf: (entry: E) => SummaryGroup
): SummaryRow[] {
  const groups = new Map<string, SummaryRow>();

  for (const entry of entries) {
    const { key, label } = groupOf(entry);
    const row = groups.get(key) ?? { key, label, count: 0, income: 0, expenses: 0, net: 0 };
    row.count += 1;
    if (entry.value >= 0) {
      row.income += entry.value;
    } else {
      row.expenses += entry.value;
    }
    groups.set(key, row);
  }

  return [...groups.values()].map((row) => ({
    ...row,
    income: roundToCents(row.income),
    expenses: roundToCents(row.expenses),
    net: roundToCents(row.income + row.expenses),
  }));
}

export function totalRow(rows: SummaryRow[]): SummaryRow {
  return rows.reduce(
    (total, row) => ({
      ...total,
      count: total.count + row.count,
      income: roundToCents(total.income + row.income),
      expenses: roundToCents(total.expenses + row.expenses),
      net: roundToCents(total.net + row.net),
    }),
    { key: 'total', label: t('labelTotal'), count: 0, income: 0, expenses: 0, net: 0 }
  );
}

function figuresOf({ count, income, expenses, net }: SummaryFigures): SummaryFigures {
  return { count, income, expenses, net };
}

/**
 * The category rows as the web's category report shows them (mdb.js 41892-41925): each top-level
 * category sums its subcategories, which come right after it. A parent without entries of its own
 * gets a row too. Biggest spending first, at both levels. `rows` holds each entry once, so the grand
 * total comes from it, never from the result.
 */
export function rollUpCategories(rows: SummaryRow[], parentOf: (row: SummaryRow) => SummaryGroup | null | undefined): CategoryRow[] {
  const families = new Map<string, { group: SummaryGroup; own: SummaryRow[]; children: SummaryRow[] }>();
  for (const row of rows) {
    const parent = parentOf(row);
    const group = parent ?? row;
    const family = families.get(group.key) ?? { group, own: [], children: [] };
    (parent ? family.children : family.own).push(row);
    families.set(group.key, family);
  }

  return [...families.values()]
    .map(({ group, own, children }) => ({
      top: {
        key: group.key,
        label: group.label,
        parent: null,
        ...figuresOf(totalRow([...own, ...children])),
        own: figuresOf(totalRow(own)),
      },
      children: children
        .toSorted((a, b) => a.net - b.net)
        .map((child) => ({ ...child, parent: group.key, own: figuresOf(child) })),
    }))
    .toSorted((a, b) => a.top.net - b.top.net)
    .flatMap(({ top, children }) => [top, ...children]);
}
