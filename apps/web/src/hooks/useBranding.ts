/**
 * The agency's name and logo, for the shell.
 *
 * Read once and cached for the session - it changes only when someone saves Settings, and
 * that page invalidates this key itself. Everything in the panel that shows the brand
 * reads it from here, so nothing is hardcoded.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api-client';

export interface Branding {
  name: string;
  logoUrl: string | null;
  /** "Bardoli, Gujarat" - the line under the name in the sidebar. */
  location: string | null;
}

export const BRANDING_KEY = ['/settings/branding'];

export const useBranding = () =>
  useQuery({
    queryKey: BRANDING_KEY,
    queryFn: () => api.get<Branding>('/settings/branding'),
    staleTime: 5 * 60_000,
  });

export const useRefreshBranding = () => {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: BRANDING_KEY });
};
