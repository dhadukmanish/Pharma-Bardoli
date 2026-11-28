/**
 * A stat tile - the right form for a headline number, which is why the four figures
 * across the top of the dashboard are these and not a bar chart of four bars.
 *
 * Contract: label in sentence case with no trailing colon, a semibold value, an optional
 * line of context under it.
 *
 * The value uses the font's **proportional** figures on purpose - `tabular-nums` gives
 * every digit the width of a zero, which makes a large standalone number like
 * `₹2,90,108` look loose and gappy. Tabular figures are for columns that must line up
 * vertically (table rows, the figures beside each meter), not for display numbers.
 */

import type { LucideIcon } from 'lucide-react';

export type TileTone = 'neutral' | 'primary' | 'success';

const ICON_CLASS: Record<TileTone, string> = {
  neutral: 'bg-base-200 text-base-content/70',
  primary: 'bg-primary/10 text-primary',
  success: 'bg-success/10 text-success',
};

const VALUE_CLASS: Record<TileTone, string> = {
  neutral: '',
  primary: '',
  success: 'text-success',
};

interface StatTileProps {
  label: string;
  value: string;
  description?: string;
  icon: LucideIcon;
  tone?: TileTone;
  loading?: boolean;
}

export const StatTile = ({
  label,
  value,
  description,
  icon: Icon,
  tone = 'neutral',
  loading,
}: StatTileProps) => (
  <div className="card card-border bg-base-100">
    <div className="card-body flex-row items-start justify-between gap-3 p-4">
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wider opacity-50">{label}</p>

        {loading ? (
          <div className="skeleton mt-2 h-7 w-24" />
        ) : (
          <p className={`mt-1 truncate text-2xl font-semibold ${VALUE_CLASS[tone]}`}>{value}</p>
        )}

        {description && <p className="mt-1 text-xs opacity-60">{description}</p>}
      </div>

      <span
        className={`grid size-10 shrink-0 place-items-center rounded-box ${ICON_CLASS[tone]}`}
        // The icon repeats the label, so it is decoration as far as a screen reader goes.
        aria-hidden="true"
      >
        <Icon className="size-5" />
      </span>
    </div>
  </div>
);
