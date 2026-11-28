/**
 * Everything a master screen needs: the list with its paging and search, and the three
 * mutations. Written once so the four master pages differ only in their columns and form.
 *
 * Search is debounced, and the page resets to 1 whenever it changes - otherwise typing a
 * narrower search while on page 3 shows an empty table that looks like "no results".
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Paginated } from '@bpa/types';
import { ApiError, api } from '../lib/api-client';
import { toast } from '../components/Toasts';

export const useDebounced = <T,>(value: T, ms = 300): T => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
};

export interface MasterOptions {
  /** The API path, e.g. `/doctors`. Also the query key. */
  resource: string;
  /** For the toasts: "Doctor saved", "Doctor removed". */
  label: string;
  pageSize?: number;
  /** Extra query parameters, e.g. a salesperson filter. */
  params?: Record<string, string | number | undefined>;
}

export const useMaster = <T,>({ resource, label, pageSize = 25, params }: MasterOptions) => {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounced(search);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  // Stable across renders so the query key does not change on every keystroke.
  const extra = useMemo(() => params ?? {}, [params]);

  const query = useQuery({
    queryKey: [resource, { page, search: debouncedSearch, pageSize, ...extra }],
    queryFn: () =>
      api.list<T>(resource, { page, pageSize, search: debouncedSearch || undefined, ...extra }),
    // Keeps the previous page's rows on screen while the next one loads, so the table
    // does not flash empty between pages.
    placeholderData: (prev) => prev as Paginated<T> | undefined,
  });

  /**
   * Invalidating by prefix, not by the exact key: a save made on page 3 with a search
   * active still has to refresh page 1 and the unfiltered list, and the options endpoints
   * that other screens' pickers read from.
   */
  const invalidate = useCallback(() => {
    void qc.invalidateQueries({ queryKey: [resource] });
    void qc.invalidateQueries({ queryKey: [`${resource}/options`] });
  }, [qc, resource]);

  const create = useMutation({
    mutationFn: (body: unknown) => api.post<T>(resource, body),
    onSuccess: () => {
      invalidate();
      toast.success(`${label} saved`);
    },
  });

  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: unknown }) =>
      api.put<T>(`${resource}/${id}`, body),
    onSuccess: () => {
      invalidate();
      toast.success(`${label} updated`);
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete<unknown>(`${resource}/${id}`),
    onSuccess: () => {
      invalidate();
      toast.success(`${label} removed`);
    },
    onError: (err) => {
      // A refused delete is the normal case here, not a fault: "this doctor has 7
      // invoices". The server's sentence is the useful one, so show it as it is.
      toast.error(err instanceof ApiError ? err.message : `Could not remove the ${label.toLowerCase()}`);
    },
  });

  return {
    rows: query.data?.items ?? [],
    pagination: query.data?.pagination,
    isLoading: query.isPending,
    error: query.error instanceof Error ? query.error.message : null,
    page,
    setPage,
    search,
    setSearch,
    debouncedSearch,
    create,
    update,
    remove,
  };
};

/** The `/options` lists the pickers use - whole, unpaginated, and cached for longer. */
export const useOptions = <T,>(resource: string, enabled = true) =>
  useQuery({
    queryKey: [`${resource}/options`],
    queryFn: () => api.get<T[]>(`${resource}/options`),
    enabled,
    staleTime: 60_000,
  });

/** Turns an ApiError's `fields` into the shape the form components expect. */
export const fieldErrorsOf = (err: unknown): Record<string, string> =>
  err instanceof ApiError ? (err.fields ?? {}) : {};

export const messageOf = (err: unknown, fallback = 'Something went wrong'): string =>
  err instanceof ApiError ? err.message : fallback;
