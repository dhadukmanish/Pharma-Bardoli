/**
 * The envelope every endpoint answers in. The web client's `list()` helper reads exactly
 * this shape, so a route that invents its own breaks the caller rather than itself.
 *
 *   one thing    { success: true, data: T }
 *   a list       { success: true, data: { items: T[], pagination: PaginationMeta } }
 *   a failure    { success: false, error: { message, code?, fields? } }
 */

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface Paginated<T> {
  items: T[];
  pagination: PaginationMeta;
}

export interface ApiSuccess<T> {
  success: true;
  data: T;
}

export interface ApiFailure {
  success: false;
  error: {
    message: string;
    code?: string;
    /** Per-field messages, keyed by the form field name, for a 422 from zod. */
    fields?: Record<string, string>;
  };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

export interface ListQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
}

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 200;

export const buildPagination = (
  page: number,
  pageSize: number,
  total: number,
): PaginationMeta => {
  const totalPages = pageSize > 0 ? Math.ceil(total / pageSize) : 0;
  return {
    page,
    pageSize,
    total,
    totalPages,
    hasNext: page < totalPages,
    hasPrev: page > 1,
  };
};
