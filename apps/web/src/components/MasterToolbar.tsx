/**
 * The bar above every master table: a title, a search box, and the one primary action.
 *
 * The Add button is simply not rendered when the user cannot create - showing a button
 * that answers "you do not have access to this" is worse than not offering it.
 */

import type { ReactNode } from 'react';
import { Plus, Search, X } from 'lucide-react';

interface MasterToolbarProps {
  title: string;
  subtitle?: string;
  search?: string;
  onSearch?: (value: string) => void;
  searchPlaceholder?: string;
  addLabel?: string;
  onAdd?: () => void;
  extra?: ReactNode;
}

export const MasterToolbar = ({
  title,
  subtitle,
  search,
  onSearch,
  searchPlaceholder = 'Search…',
  addLabel,
  onAdd,
  extra,
}: MasterToolbarProps) => (
  <div className="flex flex-col gap-3 border-b border-base-300 p-4 sm:flex-row sm:items-center sm:justify-between">
    <div>
      <h2 className="text-base font-bold">{title}</h2>
      {subtitle && <p className="text-xs opacity-60">{subtitle}</p>}
    </div>

    <div className="flex flex-wrap items-center gap-2">
      {extra}

      {onSearch && (
        <label className="input input-sm w-full sm:w-56">
          <Search className="size-4 opacity-50" />
          <input
            type="search"
            value={search ?? ''}
            onChange={(e) => onSearch(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
          />
          {search ? (
            <button
              type="button"
              onClick={() => onSearch('')}
              aria-label="Clear the search"
              className="opacity-50 hover:opacity-100"
            >
              <X className="size-4" />
            </button>
          ) : null}
        </label>
      )}

      {onAdd && addLabel && (
        <button type="button" onClick={onAdd} className="btn btn-primary btn-sm">
          <Plus className="size-4" />
          <span className="hidden sm:inline">{addLabel}</span>
        </button>
      )}
    </div>
  </div>
);
