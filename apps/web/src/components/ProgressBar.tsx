/**
 * A meter: one doctor's purchase against their scheme target.
 *
 * This is a meter, not a chart - a single ratio against a limit - so it follows the meter
 * spec rather than any categorical palette: the unfilled track is a **lighter step of the
 * same hue as the fill**, so the state reads across the whole bar instead of the fill
 * floating on neutral grey.
 *
 * TWO fill colours, not three. The client's mockup banded the bar sky / teal / emerald at
 * 0 / 50 / 100%, which means a doctor's bar changes hue as they progress and the boundary
 * at 50% encodes nothing the printed percentage does not already say. Here `primary`
 * carries magnitude for every in-progress doctor and `success` marks the one thing the
 * agency acts on - the target being reached, which is a real change of state and the only
 * place a status colour belongs.
 */

import { formatINR, schemeProgress } from '@bpa/shared';
import { Trophy } from 'lucide-react';

// Tailwind only generates class names it can see as literal text, so both are spelled out.
// `bg-*/15` replaces daisyUI's neutral track with a light step of the fill's own hue.
const METER = {
  done: {
    bar: 'progress progress-success bg-success/15',
    badge: 'badge badge-sm badge-success badge-soft',
  },
  going: {
    bar: 'progress progress-primary bg-primary/15',
    badge: 'badge badge-sm badge-soft',
  },
} as const;

interface ProgressBarProps {
  achieved: number;
  target: number;
  /** Shows the remaining-or-unlocked line under the bar. Off in a dense table row. */
  showAmounts?: boolean;
  compact?: boolean;
}

export const ProgressBar = ({
  achieved,
  target,
  showAmounts = true,
  compact,
}: ProgressBarProps) => {
  const p = schemeProgress(achieved, target);
  const tone = p.isAchieved ? METER.done : METER.going;

  return (
    <div className={compact ? 'w-full' : 'w-full space-y-1'}>
      <div className="flex items-center justify-between gap-2">
        <span className={tone.badge}>
          {p.isAchieved && <Trophy className="size-3" />}
          {/* The true percentage, which can exceed 100 - only the bar is clamped. */}
          {p.percent}%
        </span>
        {/* tabular-nums here because these figures sit in a column down the card list. */}
        <span className="numeric text-xs opacity-70">
          {formatINR(p.achieved)} / {formatINR(p.target)}
        </span>
      </div>

      <progress
        className={`${tone.bar} w-full`}
        value={p.barPercent}
        max={100}
        // The bar's own accessible name, so the figure is not colour-and-width alone.
        aria-label={`${formatINR(p.achieved)} of ${formatINR(p.target)}, ${p.percent} percent`}
      />

      {showAmounts && (
        <div className="flex justify-between text-xs opacity-60">
          {p.isAchieved ? (
            <span className="font-medium text-success">Reward unlocked</span>
          ) : (
            <span>
              Remaining <strong className="numeric">{formatINR(p.remaining)}</strong>
            </span>
          )}
        </div>
      )}
    </div>
  );
};
