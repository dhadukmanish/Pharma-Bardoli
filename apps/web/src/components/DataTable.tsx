/**
 * The table every master list uses, so loading, empty, error and "no search results" look
 * the same everywhere - and so each page does not reinvent four states and get one wrong.
 *
 * On a phone a wide table either squashes its columns or scrolls sideways, and both are
 * miserable to read. So columns can opt out of narrow screens with `hideBelow`, and the
 * ones that matter stay.
 */

import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Inbox, SearchX, TriangleAlert } from 'lucide-react';
import type { PaginationMeta } from '@bpa/types';

export interface Column<T> {
  key: string;
  header: string;
  /** `numeric` right-aligns and uses tabular figures - for money and counts. */
  align?: 'left' | 'right' | 'center';
  numeric?: boolean;
  /** Hides the column below this breakpoint. Spelled out below, not interpolated. */
  hideBelow?: 'sm' | 'md' | 'lg';
  render: (row: T) => ReactNode;
}

const HIDE_CLASS: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'hidden sm:table-cell',
  md: 'hidden md:table-cell',
  lg: 'hidden lg:table-cell',
};

const ALIGN_CLASS = {
  left: 'text-left',
  right: 'text-right',
  center: 'text-center',
} as const;

interface DataTableProps<T> {
  columns: Array<Column<T>>;
  rows: T[];
  rowKey: (row: T) => string;
  isLoading?: boolean;
  error?: string | null;
  /** Set when a search is active, so "nothing here" can say "nothing matched" instead. */
  searchTerm?: string;
  emptyTitle?: string;
  emptyHint?: ReactNode;
  pagination?: PaginationMeta;
  onPageChange?: (page: number) => void;
}

export const DataTable = <T,>({
  columns,
  rows,
  rowKey,
  isLoading,
  error,
  searchTerm,
  emptyTitle = 'Nothing here yet',
  emptyHint,
  pagination,
  onPageChange,
}: DataTableProps<T>) => {
  const colClass = (c: Column<T>) =>
    [c.hideBelow ? HIDE_CLASS[c.hideBelow] : '', ALIGN_CLASS[c.align ?? 'left']]
      .filter(Boolean)
      .join(' ');

  const state = error
    ? 'error'
    : isLoading
      ? 'loading'
      : rows.length === 0
        ? searchTerm
          ? 'no-match'
          : 'empty'
        : 'rows';

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="table table-sm">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} className={colClass(c)}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {state === 'rows' &&
              rows.map((row) => (
                <tr key={rowKey(row)} className="hover:bg-base-200">
                  {columns.map((c) => (
                    <td key={c.key} className={`${colClass(c)} ${c.numeric ? 'numeric' : ''}`}>
                      {c.render(row)}
                    </td>
                  ))}
                </tr>
              ))}

            {state === 'loading' &&
              // Skeleton rows rather than a spinner: the table keeps its shape, so the
              // page does not jump when the data lands.
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={`sk-${i}`}>
                  {columns.map((c) => (
                    <td key={c.key} className={colClass(c)}>
                      <div className="skeleton h-4 w-full" />
                    </td>
                  ))}
                </tr>
              ))}

            {state !== 'rows' && state !== 'loading' && (
              <tr>
                <td colSpan={columns.length} className="py-10 text-center">
                  <div className="flex flex-col items-center gap-2">
                    {state === 'error' ? (
                      <>
                        <TriangleAlert className="size-8 text-error opacity-70" />
                        <p className="text-sm font-medium text-error">{error}</p>
                      </>
                    ) : state === 'no-match' ? (
                      <>
                        <SearchX className="size-8 opacity-30" />
                        <p className="text-sm font-medium">No match for “{searchTerm}”</p>
                        <p className="text-xs opacity-60">Try a shorter search.</p>
                      </>
                    ) : (
                      <>
                        <Inbox className="size-8 opacity-30" />
                        <p className="text-sm font-medium">{emptyTitle}</p>
                        {emptyHint && <p className="text-xs opacity-60">{emptyHint}</p>}
                      </>
                    )}
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Only when there is more than one page - a pager under four rows is just noise. */}
      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between gap-2 border-t border-base-300 px-4 py-3">
          <p className="text-xs opacity-60">
            {(pagination.page - 1) * pagination.pageSize + 1}–
            {Math.min(pagination.page * pagination.pageSize, pagination.total)} of{' '}
            {pagination.total}
          </p>
          <div className="join">
            <button
              type="button"
              className="btn btn-sm join-item"
              disabled={!pagination.hasPrev}
              onClick={() => onPageChange?.(pagination.page - 1)}
              aria-label="Previous page"
            >
              <ChevronLeft className="size-4" />
            </button>
            <span className="btn btn-sm join-item pointer-events-none">
              {pagination.page} / {pagination.totalPages}
            </span>
            <button
              type="button"
              className="btn btn-sm join-item"
              disabled={!pagination.hasNext}
              onClick={() => onPageChange?.(pagination.page + 1)}
              aria-label="Next page"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
