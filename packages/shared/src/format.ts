/**
 * Formatting the agency reads. Indian digit grouping throughout - 3,15,000 and not
 * 315,000 - because that is what a lakh looks like to the people using this.
 */

const inr = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

const inrExact = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});

/** `₹3,15,000`. Whole rupees stay whole; paise show only when there are any. */
export const formatINR = (amount: number | string | null | undefined): string => {
  const n = Number(amount ?? 0);
  if (!Number.isFinite(n)) return '₹0';
  return `₹${inr.format(n)}`;
};

/** `₹165.00` - for a rate, where the paise matter even when they are zero. */
export const formatRate = (amount: number | string | null | undefined): string => {
  const n = Number(amount ?? 0);
  if (!Number.isFinite(n)) return '₹0.00';
  return `₹${inrExact.format(n)}`;
};

/** `3,15,000` with no symbol, for a table cell that has the unit in its header. */
export const formatAmount = (amount: number | string | null | undefined): string => {
  const n = Number(amount ?? 0);
  return Number.isFinite(n) ? inr.format(n) : '0';
};

/**
 * `1.5 L`, `3.2 Cr` - for a KPI tile where the exact rupee is noise. Below a lakh it
 * falls back to the full number, because "0.4 L" is harder to read than "40,000".
 */
export const formatCompactINR = (amount: number | string | null | undefined): string => {
  const n = Number(amount ?? 0);
  if (!Number.isFinite(n)) return '₹0';
  const abs = Math.abs(n);
  if (abs >= 10_000_000) return `₹${(n / 10_000_000).toFixed(2)} Cr`;
  if (abs >= 100_000) return `₹${(n / 100_000).toFixed(2)} L`;
  return `₹${inr.format(n)}`;
};

/** `24 Nov 2026` - the mockup's format, and the one the ledger uses. */
export const formatDate = (value: Date | string | null | undefined): string => {
  if (!value) return '-';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

/** `2026-11-24` - what an `<input type="date">` wants. */
export const toDateInput = (value: Date | string | null | undefined): string => {
  if (!value) return '';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
};

/**
 * `98250 11223` - ten digits split 5 and 5, the way the client types them. Anything that
 * is not a plain ten-digit number is handed back untouched rather than mangled.
 */
export const formatMobile = (value: string | null | undefined): string => {
  if (!value) return '-';
  const digits = value.replace(/\D/g, '');
  if (digits.length === 10) return `${digits.slice(0, 5)} ${digits.slice(5)}`;
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return value;
};

/** Digits only, which is what the WhatsApp gateway accepts. */
export const toDigits = (value: string | null | undefined): string =>
  (value ?? '').replace(/\D/g, '');

export const initialsOf = (name: string | null | undefined): string =>
  (name ?? '')
    .replace(/^(dr\.?|mr\.?|mrs\.?|ms\.?)\s+/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || '?';
