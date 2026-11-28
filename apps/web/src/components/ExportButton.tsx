/**
 * Downloads a CSV from an export endpoint.
 *
 * It cannot be a plain `<a href>`: the access token lives in memory and goes in an
 * Authorization header, which a link cannot carry. So the file is fetched, turned into a
 * blob and handed to a temporary anchor - the same thing the browser would have done, with
 * the header attached.
 *
 * The filename comes from the server's `Content-Disposition`, so the date in it is the
 * server's and every export in the agency's downloads folder is named the same way.
 */

import { useState } from 'react';
import { Download } from 'lucide-react';
import { can } from '@bpa/shared';
import type { PermissionKey } from '@bpa/types';
import { api } from '../lib/api-client';
import { useAuth } from '../lib/auth-store';
import { toast } from './Toasts';

interface ExportButtonProps {
  /** e.g. `/exports/sales` */
  path: string;
  label?: string;
  permission: PermissionKey;
  compact?: boolean;
}

const filenameFrom = (disposition: string | null, fallback: string) => {
  const match = disposition?.match(/filename="?([^"]+)"?/);
  return match?.[1] ?? fallback;
};

export const ExportButton = ({
  path,
  label = 'Export',
  permission,
  compact,
}: ExportButtonProps) => {
  const user = useAuth((s) => s.user)!;
  const [busy, setBusy] = useState(false);

  if (!can(user.permissions, user.isSuperAdmin, permission)) return null;

  const download = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1${path}`, {
        credentials: 'include',
        headers: api.authHeader(),
      });

      if (!res.ok) {
        // An error here comes back as JSON, not a CSV - show what it said.
        const body = (await res.json().catch(() => null)) as
          | { error?: { message?: string } }
          | null;
        throw new Error(body?.error?.message ?? `Export failed (HTTP ${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filenameFrom(res.headers.get('content-disposition'), 'export.csv');
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Without this the blob is held for the life of the page - a few exports and the
      // tab is sitting on megabytes it will never use again.
      URL.revokeObjectURL(url);

      toast.success('Downloaded');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not export');
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void download()}
      disabled={busy}
      className={compact ? 'btn btn-ghost btn-sm btn-square' : 'btn btn-outline btn-sm'}
      aria-label={`${label} as a spreadsheet`}
      title="Download as a CSV, which Excel opens"
    >
      {busy ? (
        <span className="loading loading-spinner loading-xs" />
      ) : (
        <Download className="size-4" />
      )}
      {!compact && <span className="hidden sm:inline">{label}</span>}
    </button>
  );
};
