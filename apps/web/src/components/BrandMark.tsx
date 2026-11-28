/**
 * The agency's logo, or its initials when no logo has been uploaded.
 *
 * One component so the sidebar, the login page and anything printed show the same thing,
 * and so "no logo yet" is a designed state rather than a broken image.
 */

import { Pill } from 'lucide-react';
import { initialsOf } from '@bpa/shared';

const SIZE = {
  sm: { box: 'size-9', text: 'text-xs', icon: 'size-4' },
  md: { box: 'size-10', text: 'text-sm', icon: 'size-5' },
  lg: { box: 'size-14', text: 'text-lg', icon: 'size-7' },
} as const;

interface BrandMarkProps {
  name?: string | null;
  logoUrl?: string | null;
  size?: keyof typeof SIZE;
}

export const BrandMark = ({ name, logoUrl, size = 'md' }: BrandMarkProps) => {
  const s = SIZE[size];

  if (logoUrl) {
    return (
      <span
        className={`${s.box} grid shrink-0 place-items-center overflow-hidden rounded-box bg-base-100`}
      >
        <img
          src={logoUrl}
          alt={name ? `${name} logo` : 'Agency logo'}
          // `contain`, not `cover`: a logo cropped to fill a square is a logo with its
          // edges cut off, and the agency will notice.
          className="size-full object-contain"
        />
      </span>
    );
  }

  return (
    <span
      className={`${s.box} grid shrink-0 place-items-center rounded-box bg-primary font-bold text-primary-content ${s.text}`}
      aria-hidden="true"
    >
      {name ? initialsOf(name) : <Pill className={s.icon} />}
    </span>
  );
};
