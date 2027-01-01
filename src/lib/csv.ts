import { UnknownValue } from './unknown-value.js';

type CsvValue = string | number | UnknownValue | null | undefined;

function escapeField(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  // The word --json prints, the same in any language.
  const text = value instanceof UnknownValue ? value.toJSON() : String(value);
  return /[",\r\n]|^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** RFC 4180 CSV: comma-separated, CRLF line endings, fields quoted only when needed. */
export function toCsv(header: string[], rows: CsvValue[][]): string {
  return [header, ...rows].map((row) => row.map(escapeField).join(',')).join('\r\n') + '\r\n';
}
