import { t } from './i18n/index.js';
import { parseInteger } from '../utils/parse.js';

export function toLocalDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * The current moment, the one clock commands read "today" from. MDCLI_TODAY
 * (YYYY-MM-DD) moves it to that local day, keeping the time of day: the test
 * setup pins it so tests do not depend on the day they run.
 */
export function now(): Date {
  const current = new Date();
  const override = process.env.MDCLI_TODAY;
  if (override === undefined || override === '') return current;
  if (!isCalendarDate(override)) {
    throw new Error(t('errorInvalidTodayOverride', override));
  }
  const [year, month, day] = dateParts(override);
  current.setFullYear(year, month - 1, day);
  return current;
}

/** The current moment from now() in epoch milliseconds, as the web stamps an import. */
export function nowMs(): number {
  return now().getTime();
}

/** Today's local calendar day (YYYY-MM-DD), from now(). */
export function today(): string {
  return toLocalDateString(now());
}

declare const dateRangeBrand: unique symbol;

/**
 * An inclusive YYYY-MM-DD range. The brand makes `dateRange` and `monthRange`
 * the only constructors, so start <= end holds by type.
 */
export interface DateRange {
  readonly start: string;
  readonly end: string;
  readonly [dateRangeBrand]: true;
}

/** The inclusive range from start to end. Null when start is after end. */
export function dateRange(start: string, end: string): DateRange | null {
  // eslint-disable-next-line local/no-type-assertion -- the brand constructor: start <= end was checked or holds by construction, and only these functions brand a DateRange.
  return start > end ? null : ({ start, end } as DateRange);
}

/** January 1 to December 31 of a calendar year. Same year, so start <= end holds. */
export function yearRange(year: number): DateRange {
  const yyyy = String(year).padStart(4, '0');
  // eslint-disable-next-line local/no-type-assertion -- the brand constructor: start <= end was checked or holds by construction, and only these functions brand a DateRange.
  return { start: `${yyyy}-01-01`, end: `${yyyy}-12-31` } as DateRange;
}

const YEAR_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** True for YYYY-MM with a month 01-12. */
export function isYearMonth(value: string): boolean {
  return YEAR_MONTH.test(value);
}

/** First and last calendar day of a YYYY-MM month. Throws when the month is not real. */
export function monthRange(month: string): DateRange {
  if (!isYearMonth(month)) {
    throw new Error(t('errorInvalidInvoiceMonth', month));
  }
  const [year, mon] = dateParts(month);
  // eslint-disable-next-line local/no-type-assertion -- the brand constructor: start <= end was checked or holds by construction, and only these functions brand a DateRange.
  return { start: `${month}-01`, end: toLocalDateString(new Date(year, mon, 0)) } as DateRange;
}

/** First and last calendar day of the current local month. */
export function getCurrentMonthRange(): { startDate: string; endDate: string } {
  const { start, end } = monthRange(today().slice(0, 7));
  return { startDate: start, endDate: end };
}

/** Year, month and day of a YYYY-MM-DD date; a part that is missing or not plain digits is NaN. */
function dateParts(date: string): [year: number, month: number, day: number] {
  const [year = '', month = '', day = ''] = date.split('-');
  return [datePart(year), datePart(month), datePart(day)];
}

function datePart(text: string): number {
  return parseInteger(text) ?? Number.NaN;
}

/** Shifts a YYYY-MM-DD due date by whole months, clamping the day. */
export function shiftDueDate(dueDate: string, months: number): string {
  const [year, month, day] = dateParts(dueDate);
  const target = new Date(year, month - 1 + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return toLocalDateString(target);
}

/** Validates a YYYY-MM invoice month (month 01-12). Throws a message for the user otherwise. */
export function parseInvoiceMonth(value: string): string {
  if (!isYearMonth(value)) {
    throw new Error(t('errorInvalidInvoiceMonth', value));
  }
  return value;
}

/**
 * Due date of a card's invoice in a YYYY-MM month, from any of its due dates
 * (proximoVencimento). Reads the day from the string: new Date('2026-11-16')
 * is UTC midnight, which is the 15th in Brazil (real use 2026-10-19). The day
 * is clamped (31 -> Feb 28).
 */
export function dueDateInMonth(month: string, anyDueDate: string): string {
  return shiftDueDate(`${parseInvoiceMonth(month)}-${anyDueDate.slice(8, 10)}`, 0);
}

/** Sort order of two YYYY-MM-DD dates (plain string order). */
export function compareDates(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** True for a real YYYY-MM-DD calendar day (rejects 2026-02-31). */
export function isCalendarDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const [year, month, day] = dateParts(value);
  const date = new Date(year, month - 1, day);
  return date.getMonth() === month - 1 && date.getDate() === day;
}

/**
 * Moves a YYYY-MM-DD date by `count` days, weeks, months or years, the way
 * the web app (moment's add) does: months and years clamp the day to the end
 * of the target month, so Jan 31 + 1 month is Feb 28/29.
 */
export function addInterval(date: string, count: number, interval: 'd' | 'w' | 'M' | 'y'): string {
  if (interval === 'M') return shiftDueDate(date, count);
  if (interval === 'y') return shiftDueDate(date, count * 12);
  const [year, month, day] = dateParts(date);
  const days = interval === 'w' ? count * 7 : count;
  return toLocalDateString(new Date(year, month - 1, day + days));
}

const GROUPINGS = {
  day: { step: 'd', keyLength: 10 },
  month: { step: 'M', keyLength: 7 },
  year: { step: 'y', keyLength: 4 },
} as const;

type Grouping = keyof typeof GROUPINGS;

/** The day, month or year a YYYY-MM-DD date falls in: `YYYY-MM-DD`, `YYYY-MM` or `YYYY`. */
export function periodKey(date: string, by: Grouping): string {
  return date.slice(0, GROUPINGS[by].keyLength);
}

/** The key of every day, month or year from start to end, both included. */
export function periodKeys(start: string, end: string, by: Grouping): string[] {
  const last = periodKey(end, by);
  const keys: string[] = [];
  for (let count = 0; ; count += 1) {
    const key = periodKey(addInterval(start, count, GROUPINGS[by].step), by);
    if (key > last) return keys;
    keys.push(key);
  }
}

/** The API sends `YYYY-MM-DD` or `YYYY-MM-DDT00:00:00`; only the calendar day counts. */
export function calendarDay(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const day = value.slice(0, 10);
  return isCalendarDate(day) ? day : null;
}
