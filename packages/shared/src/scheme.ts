/**
 * Scheme progress - the one calculation this app exists for.
 *
 * It lives here, shared, so the API and the panel can never disagree about what a
 * doctor's percentage is. The API computes it for the dashboard; the panel uses the same
 * function to render a bar it has the numbers for without another round trip.
 *
 * Nothing in here reads a stored `achieved` column, because there is no such column -
 * see the note in CLAUDE.md. `achieved` is always a sum of sale lines inside the scheme's
 * date window, plus whatever the doctor had done before the system existed.
 */

export interface SchemeProgress {
  target: number;
  achieved: number;
  /** The true figure, which can exceed 100. Show this number. */
  percent: number;
  /** Clamped to 0-100. Use this for a bar width. */
  barPercent: number;
  remaining: number;
  isAchieved: boolean;
}

export const schemeProgress = (achieved: number, target: number): SchemeProgress => {
  const safeAchieved = Number.isFinite(achieved) && achieved > 0 ? achieved : 0;
  const safeTarget = Number.isFinite(target) && target > 0 ? target : 0;

  // A doctor with no scheme, or a scheme with no target, is 0% rather than a division by
  // zero dressed up as Infinity.
  const percent = safeTarget > 0 ? Math.round((safeAchieved / safeTarget) * 100) : 0;

  return {
    target: safeTarget,
    achieved: safeAchieved,
    percent,
    barPercent: Math.min(100, Math.max(0, percent)),
    remaining: Math.max(0, safeTarget - safeAchieved),
    isAchieved: safeTarget > 0 && safeAchieved >= safeTarget,
  };
};

/*
 * There is deliberately no `progressTone` helper here any more.
 *
 * An earlier version banded the bar into three hues at 0 / 50 / 100%, following the
 * client's mockup. The colour of a meter belongs with the component that draws it
 * (apps/web/src/components/ProgressBar.tsx), and it is now two states rather than three -
 * the reasoning is in that file. Leaving a three-tone helper here would have been a second,
 * contradicting answer for anything that found it first.
 */

/**
 * Whether a sale counts toward a scheme. Compared on calendar days, not instants: a sale
 * dated on the closing day of a scheme is inside it.
 */
export const isWithinScheme = (
  saleDate: Date | string,
  startDate: Date | string,
  endDate: Date | string,
): boolean => {
  const day = (d: Date | string) => {
    const date = typeof d === 'string' ? new Date(d) : d;
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  };
  const sale = day(saleDate);
  return sale >= day(startDate) && sale <= day(endDate);
};

/**
 * The Indian financial year a date falls in, as `2026-27`, used for invoice numbering.
 * April to March, which is why the month is compared to 3 (April, zero-based).
 */
export const fiscalYearOf = (date: Date = new Date()): string => {
  const year = date.getFullYear();
  const startYear = date.getMonth() >= 3 ? year : year - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
};
