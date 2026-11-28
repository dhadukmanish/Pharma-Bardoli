/**
 * CSV the agency can open in Excel.
 *
 * CSV rather than a real .xlsx, deliberately: Excel opens it, Google Sheets opens it, it
 * costs no dependency, and what the agency actually does with an export is paste it into
 * a sheet they already have. A genuine .xlsx would only be worth its library if we needed
 * formatting or formulas, and we do not.
 *
 * Two things that are easy to get wrong and are handled here:
 *
 *   - **The BOM.** Without it Excel on Windows reads the file as the system codepage, and
 *     every rupee sign and Gujarati name comes out as mojibake. The three bytes fix it.
 *   - **Formula injection.** A cell starting `=`, `+`, `-` or `@` is executed by Excel when
 *     the file is opened. A doctor called `=cmd|...` would be a live formula on the
 *     agency's machine, so those cells are prefixed with a quote.
 */

export type CsvValue = string | number | boolean | Date | null | undefined;

const DANGEROUS = /^[=+\-@\t\r]/;

const cell = (value: CsvValue): string => {
  if (value === null || value === undefined) return '';

  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';

  let text = String(value);

  // Excel executes a leading =, +, - or @. A leading apostrophe makes it text again, and
  // Excel does not display the apostrophe.
  if (DANGEROUS.test(text)) text = `'${text}`;

  // Quote when the text contains a delimiter, a quote or a newline; double any quotes
  // inside it. Quoting everything would be valid too, but it makes the raw file harder
  // for a person to read, and people do open these in Notepad.
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
};

export interface CsvColumn<T> {
  header: string;
  value: (row: T) => CsvValue;
}

export const toCsv = <T>(rows: T[], columns: Array<CsvColumn<T>>): string => {
  const lines = [columns.map((c) => cell(c.header)).join(',')];
  for (const row of rows) lines.push(columns.map((c) => cell(c.value(row))).join(','));
  // CRLF, which is what Excel expects and what every other tool tolerates.
  return `﻿${lines.join('\r\n')}\r\n`;
};

/** `bardoli-sales-2026-11-28.csv` - dated, so a folder of exports stays sortable. */
export const exportFilename = (what: string): string =>
  `bardoli-${what}-${new Date().toISOString().slice(0, 10)}.csv`;
