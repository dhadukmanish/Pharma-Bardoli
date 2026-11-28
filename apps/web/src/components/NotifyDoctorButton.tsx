/**
 * "Send them a WhatsApp" — from the register, where the agency is already looking at the
 * doctor they want to tell.
 *
 * It previews the real message first. The agency writes these templates themselves, often
 * in Gujarati, and a placeholder they mistyped is invisible until somebody's phone shows
 * `{doctor_nam}` — so the message is read back before it is queued, never after.
 */

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { MessageCircle, Send, TriangleAlert } from 'lucide-react';
import { can, formatMobile } from '@bpa/shared';
import { ApiError, api } from '../lib/api-client';
import { useAuth } from '../lib/auth-store';
import { Modal } from './Modal';
import { FormAlert } from './FormField';
import { toast } from './Toasts';

interface Preview {
  to: string | null;
  doctorName: string;
  isAchieved: boolean;
  message: string;
}

interface NotifyDoctorButtonProps {
  doctorSchemeId: string;
  doctorName: string;
  isAchieved: boolean;
  /** Rendered as a small square icon button in a table row. */
  compact?: boolean;
}

export const NotifyDoctorButton = ({
  doctorSchemeId,
  doctorName,
  isAchieved,
  compact,
}: NotifyDoctorButtonProps) => {
  const user = useAuth((s) => s.user)!;
  const mayManage = can(user.permissions, user.isSuperAdmin, 'whatsapp:manage');
  const [open, setOpen] = useState(false);

  // Congratulations when they are there, a progress nudge when they are not. The server
  // refuses ACHIEVED below target anyway, so this is the agency being offered the right
  // one rather than picking from two.
  const kind = isAchieved ? 'ACHIEVED' : 'PROGRESS';

  const preview = useQuery({
    queryKey: ['/whatsapp/preview', doctorSchemeId, kind],
    queryFn: () =>
      api.get<Preview>(`/whatsapp/preview?doctorSchemeId=${doctorSchemeId}&kind=${kind}`),
    enabled: open,
  });

  const send = useMutation({
    mutationFn: () =>
      api.post<{ queued: boolean; alreadyQueued: boolean }>('/whatsapp/notify', {
        doctorSchemeId,
        kind,
      }),
    onSuccess: (res) => {
      setOpen(false);
      toast.success(
        res.alreadyQueued
          ? `Already queued for ${doctorName} — it will not be sent twice`
          : `Queued for ${doctorName}`,
      );
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : 'Could not queue the message'),
  });

  if (!mayManage) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={compact ? 'btn btn-ghost btn-xs btn-square' : 'btn btn-sm'}
        aria-label={`Send ${doctorName} a WhatsApp message`}
        title="Send a WhatsApp message"
      >
        <MessageCircle className="size-3.5" />
        {!compact && (isAchieved ? 'Congratulate' : 'Send progress')}
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={isAchieved ? `Congratulate ${doctorName}` : `Send ${doctorName} their progress`}
        description="This is exactly what their phone will show."
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={send.isPending || !preview.data?.to}
              onClick={() => send.mutate()}
            >
              {send.isPending ? (
                <span className="loading loading-spinner loading-xs" />
              ) : (
                <Send className="size-4" />
              )}
              Queue it
            </button>
          </>
        }
      >
        {preview.isPending ? (
          <div className="skeleton h-40 w-full" />
        ) : preview.error ? (
          <FormAlert tone="error">
            {preview.error instanceof Error ? preview.error.message : 'Could not build a preview'}
          </FormAlert>
        ) : (
          <div className="space-y-3">
            {!preview.data?.to && (
              <FormAlert tone="warning">
                <span className="flex items-start gap-1.5">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                  <span>
                    {doctorName} has no mobile number saved, so there is nowhere to send this.
                    Add one under Account Master → Doctor Group.
                  </span>
                </span>
              </FormAlert>
            )}

            {preview.data?.to && (
              <p className="text-xs opacity-70">
                To <strong className="numeric">{formatMobile(preview.data.to)}</strong>
              </p>
            )}

            {/* The message as typed, whitespace and all - this is a preview, not a render. */}
            <pre className="whitespace-pre-wrap rounded-box border border-base-300 bg-base-200 p-3 font-sans text-sm">
              {preview.data?.message}
            </pre>

            <p className="text-xs opacity-60">
              It goes into the queue rather than straight out. If the gateway is busy it waits
              and is retried. The same message is never queued twice.
            </p>
          </div>
        )}
      </Modal>
    </>
  );
};
