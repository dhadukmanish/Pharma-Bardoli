/**
 * Query parsing for every list endpoint, so paging and sorting behave the same way
 * everywhere and no route has to re-derive them.
 *
 * Sort fields are checked against a whitelist the route supplies. `sortBy` goes straight
 * into a Prisma `orderBy`, and Prisma will happily order by a column the caller should not
 * be able to see or that does not exist - a whitelist turns "?sortBy=passwordHash" into a
 * 400 rather than an error from the database.
 */

import type { Request } from 'express';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, buildPagination } from '@bpa/types';
import { badRequest } from './http';

export interface ParsedListQuery<TSort extends string> {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
  search: string;
  sortBy: TSort;
  sortDir: 'asc' | 'desc';
  /** True when the caller asked for everything - used by the export endpoints. */
  all: boolean;
}

export interface ListQueryOptions<TSort extends string> {
  sortable: readonly TSort[];
  defaultSort: TSort;
  defaultDir?: 'asc' | 'desc';
  /** Allows `?pageSize=all`, for an export. */
  allowAll?: boolean;
}

const positiveInt = (raw: unknown, fallback: number): number => {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

export const parseListQuery = <TSort extends string>(
  req: Request,
  opts: ListQueryOptions<TSort>,
): ParsedListQuery<TSort> => {
  const q = req.query;

  const all = opts.allowAll === true && String(q.pageSize ?? '') === 'all';

  const page = positiveInt(q.page, 1);
  const requested = positiveInt(q.pageSize, DEFAULT_PAGE_SIZE);
  // Capped rather than rejected: a caller asking for 10,000 rows gets the maximum, not an
  // error, and the pagination block tells them there is more.
  const pageSize = all ? MAX_PAGE_SIZE : Math.min(requested, MAX_PAGE_SIZE);

  const rawSort = typeof q.sortBy === 'string' ? q.sortBy : '';
  if (rawSort && !opts.sortable.includes(rawSort as TSort)) {
    throw badRequest(`Cannot sort by "${rawSort}"`);
  }
  const sortBy = (rawSort || opts.defaultSort) as TSort;

  const rawDir = typeof q.sortDir === 'string' ? q.sortDir.toLowerCase() : '';
  const sortDir = rawDir === 'asc' || rawDir === 'desc' ? rawDir : (opts.defaultDir ?? 'asc');

  const search = typeof q.search === 'string' ? q.search.trim().slice(0, 100) : '';

  return {
    page,
    pageSize,
    skip: all ? 0 : (page - 1) * pageSize,
    take: pageSize,
    search,
    sortBy,
    sortDir,
    all,
  };
};

/** Pairs the rows with the envelope `okList` wants. */
export const paginate = <T>(items: T[], total: number, q: { page: number; pageSize: number }) => ({
  items,
  pagination: buildPagination(q.page, q.pageSize, total),
});

/**
 * Case-insensitive "contains" across several columns. Prisma needs this spelled out per
 * field; building it here keeps the search behaviour identical in every module.
 */
export const searchAcross = <T extends string>(
  search: string,
  fields: readonly T[],
): Array<Record<T, { contains: string; mode: 'insensitive' }>> | undefined => {
  if (!search) return undefined;
  return fields.map(
    (field) =>
      ({ [field]: { contains: search, mode: 'insensitive' } }) as Record<
        T,
        { contains: string; mode: 'insensitive' }
      >,
  );
};
