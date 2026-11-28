import { type FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, RefreshCw, Send, ShieldAlert, Wifi } from 'lucide-react';
import { can } from '@bpa/shared';
import { api } from '../../lib/api-client';
import { useAuth } from '../../lib/auth-store';
import { fieldErrorsOf, messageOf } from '../../hooks/useMaster';
import { FormAlert, PasswordField, TextField, TextareaField } from '../../components/FormField';
import { toast } from '../../components/Toasts';

interface Config {
  enabled: boolean;
  apiUrl: string;
  device: string;
  hasToken: boolean;
  tokenHint: string | null;
  tokenUnreadable: boolean;
  progressTemplate: string;
  achievedTemplate: string;
  summaryTemplate: string;
  summaryNumber: string;
}

interface Status {
  configured: boolean;
  enabled: boolean;
  device: { ok: boolean; error?: string } | null;
  balance: { ok: boolean; error?: string; [k: string]: unknown } | null;
}

export const WhatsAppPanel = () => {
  const user = useAuth((s) => s.user)!;
  const mayManage = can(user.permissions, user.isSuperAdmin, 'whatsapp:manage');
  const qc = useQueryClient();

  const config = useQuery({
    queryKey: ['/whatsapp/config'],
    queryFn: () => api.get<Config>('/whatsapp/config'),
    enabled: mayManage,
  });

  const placeholders = useQuery({
    queryKey: ['/whatsapp/placeholders'],
    queryFn: () => api.get<Record<string, string>>('/whatsapp/placeholders'),
  });

  const [form, setForm] = useState({
    enabled: false,
    apiUrl: '',
    device: '',
    token: '',
    progressTemplate: '',
    achievedTemplate: '',
    summaryTemplate: '',
    summaryNumber: '',
  });
  const [testTo, setTestTo] = useState('');

  useEffect(() => {
    const c = config.data;
    if (!c) return;
    setForm({
      enabled: c.enabled,
      apiUrl: c.apiUrl,
      device: c.device,
      // Always blank: the panel is never given the real token, and sending a blank one
      // back means "keep what is saved".
      token: '',
      progressTemplate: c.progressTemplate,
      achievedTemplate: c.achievedTemplate,
      summaryTemplate: c.summaryTemplate,
      summaryNumber: c.summaryNumber,
    });
  }, [config.data]);

  const save = useMutation({
    mutationFn: (body: unknown) => api.put<Config>('/whatsapp/config', body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['/whatsapp/config'] });
      void qc.invalidateQueries({ queryKey: ['/whatsapp/status'] });
      toast.success('WhatsApp settings saved');
    },
  });

  const status = useMutation({
    mutationFn: () => api.get<Status>('/whatsapp/status'),
    onError: (err) => toast.error(messageOf(err, 'Could not reach the gateway')),
  });

  const sendTest = useMutation({
    mutationFn: (to: string) => api.post<{ ok: boolean; error: string | null }>('/whatsapp/test', { to }),
    onSuccess: (res) => {
      if (res.ok) toast.success('Test message sent — check the phone');
      else toast.error(res.error ?? 'The gateway refused it');
    },
    onError: (err) => toast.error(messageOf(err, 'Could not send the test')),
  });

  const fields = fieldErrorsOf(save.error);

  if (!mayManage) {
    return (
      <div role="alert" className="alert alert-info alert-soft">
        <ShieldAlert className="size-5 shrink-0" />
        <span className="text-sm">
          Only an administrator can see or change the WhatsApp settings. The token sends
          messages as the agency&rsquo;s own number and spends its credits.
        </span>
      </div>
    );
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void save
      .mutateAsync({
        ...form,
        // Omitted when blank, so the server keeps the saved one.
        token: form.token || undefined,
      })
      .catch(() => {
        /* field errors are rendered */
      });
  };

  return (
    <div className="space-y-4">
      {config.data?.tokenUnreadable && (
        <FormAlert tone="error">
          A token is saved but cannot be read — <code>SECRET_KEY</code> has changed since it was
          entered. Type the token in again below; nothing will send until you do.
        </FormAlert>
      )}

      <div className="card card-border bg-base-100">
        <form onSubmit={onSubmit} className="card-body gap-4" noValidate>
          <div>
            <h2 className="card-title text-base">Gateway</h2>
            <p className="text-xs opacity-60">
              The number messages are sent from, and the token that lets this panel send
              through it.
            </p>
          </div>

          {save.isError && Object.keys(fields).length === 0 && (
            <FormAlert tone="error">{messageOf(save.error)}</FormAlert>
          )}

          <label className="flex cursor-pointer items-start gap-3 rounded-box border border-base-300 p-3">
            <input
              type="checkbox"
              className="toggle toggle-primary toggle-sm mt-0.5"
              checked={form.enabled}
              onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
            />
            <span>
              <span className="block text-sm font-medium">Send WhatsApp messages</span>
              <span className="block text-xs opacity-60">
                While this is off, messages are still queued but nothing goes out — so you can
                set everything up and test before going live.
              </span>
            </span>
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label="Gateway address"
              required
              value={form.apiUrl}
              error={fields.apiUrl}
              onChange={(e) => setForm({ ...form, apiUrl: e.target.value })}
            />
            <TextField
              label="Sending WhatsApp number"
              inputMode="numeric"
              placeholder="9601292221"
              hint="Digits only, as the gateway knows it."
              /**
               * Chrome reads a lone text box near a password box as a username and offers
               * a saved login for it - seen filling this with an email from another site.
               * A name of its own plus `off` is what stops it.
               */
              name="bpa-whatsapp-device"
              autoComplete="off"
              value={form.device}
              error={fields.device}
              onChange={(e) => setForm({ ...form, device: e.target.value })}
            />

            <div className="sm:col-span-2">
              <PasswordField
                label="Gateway token"
                /**
                 * `new-password`, not `off`: Chrome ignores `off` on a password field and
                 * was filling this with a saved site password. Saving that silently would
                 * replace the gateway token with somebody's login.
                 */
                name="bpa-whatsapp-token"
                autoComplete="new-password"
                placeholder={
                  config.data?.hasToken
                    ? `A token is saved (${config.data.tokenHint}) — leave blank to keep it`
                    : 'Paste the token from the gateway'
                }
                hint="Stored encrypted. It is never sent back to this page, which is why the box is always empty."
                value={form.token}
                error={fields.token}
                onChange={(e) => setForm({ ...form, token: e.target.value })}
              />
            </div>
          </div>

          <div className="card-actions justify-between">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={!config.data?.hasToken || status.isPending}
              onClick={() => status.mutate()}
            >
              {status.isPending ? (
                <span className="loading loading-spinner loading-xs" />
              ) : (
                <Wifi className="size-4" />
              )}
              Check connection
            </button>

            <button type="submit" className="btn btn-primary btn-sm" disabled={save.isPending}>
              {save.isPending && <span className="loading loading-spinner loading-xs" />}
              Save settings
            </button>
          </div>

          {status.data && (
            <div
              role="alert"
              className={`alert alert-soft ${status.data.device?.ok ? 'alert-success' : 'alert-warning'}`}
            >
              <KeyRound className="size-5 shrink-0" />
              <div className="text-sm">
                <p className="font-medium">
                  {status.data.device?.ok
                    ? 'The gateway answered and the number is linked'
                    : 'The gateway answered, but the number is not ready'}
                </p>
                {status.data.device?.error && (
                  <p className="text-xs opacity-80">{status.data.device.error}</p>
                )}
                {status.data.balance?.ok === false && status.data.balance.error && (
                  <p className="text-xs opacity-80">Balance: {String(status.data.balance.error)}</p>
                )}
              </div>
            </div>
          )}
        </form>
      </div>

      {/* ------------------------------------------------------------- test */}
      <div className="card card-border bg-base-100">
        <div className="card-body gap-3">
          <div>
            <h2 className="card-title text-base">Send a test</h2>
            <p className="text-xs opacity-60">
              Goes to your own phone. Works even while sending is switched off, so you can
              check the setup before any doctor hears from the panel.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-full sm:w-56">
              <TextField
                label="Your mobile number"
                inputMode="numeric"
                placeholder="98250 11223"
                value={testTo}
                onChange={(e) => setTestTo(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!config.data?.hasToken || !testTo || sendTest.isPending}
              onClick={() => sendTest.mutate(testTo)}
            >
              {sendTest.isPending ? (
                <span className="loading loading-spinner loading-xs" />
              ) : (
                <Send className="size-4" />
              )}
              Send test
            </button>
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------- templates */}
      <div className="card card-border bg-base-100">
        <form onSubmit={onSubmit} className="card-body gap-4" noValidate>
          <div>
            <h2 className="card-title text-base">Message templates</h2>
            <p className="text-xs opacity-60">
              Write these in your own words — Gujarati is fine. Anything in curly brackets is
              replaced with the doctor&rsquo;s real figures.
            </p>
          </div>

          {placeholders.data && (
            <details className="collapse-arrow collapse border border-base-300 bg-base-200/40">
              <summary className="collapse-title text-sm font-medium">
                What you can put in a message
              </summary>
              <div className="collapse-content">
                <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
                  {Object.entries(placeholders.data).map(([key, desc]) => (
                    <div key={key} className="flex gap-2">
                      <dt>
                        <code className="rounded bg-base-300 px-1">{`{${key}}`}</code>
                      </dt>
                      <dd className="opacity-70">{desc}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </details>
          )}

          <TextareaField
            label="Progress update"
            rows={7}
            hint="Sent to a doctor to show how far along they are."
            value={form.progressTemplate}
            error={fields.progressTemplate}
            onChange={(e) => setForm({ ...form, progressTemplate: e.target.value })}
          />

          <TextareaField
            label="Target reached"
            rows={9}
            hint="Keep {reward} on a line of its own — it is filled with the scheme's whole description sentence."
            value={form.achievedTemplate}
            error={fields.achievedTemplate}
            onChange={(e) => setForm({ ...form, achievedTemplate: e.target.value })}
          />

          <TextareaField
            label="Salesperson summary"
            rows={6}
            hint="Sent to an MR with their own rolled-up figures."
            value={form.summaryTemplate}
            error={fields.summaryTemplate}
            onChange={(e) => setForm({ ...form, summaryTemplate: e.target.value })}
          />

          <div className="sm:max-w-xs">
            <TextField
              label="Summary goes to"
              inputMode="numeric"
              placeholder="Leave blank to switch the summary off"
              hint="Digits only."
              value={form.summaryNumber}
              error={fields.summaryNumber}
              onChange={(e) => setForm({ ...form, summaryNumber: e.target.value })}
            />
          </div>

          <div className="card-actions justify-end">
            <button type="submit" className="btn btn-primary btn-sm" disabled={save.isPending}>
              {save.isPending && <span className="loading loading-spinner loading-xs" />}
              Save templates
            </button>
          </div>
        </form>
      </div>

      <p className="flex items-start gap-1.5 text-xs opacity-60">
        <RefreshCw className="mt-0.5 size-3.5 shrink-0" />
        Messages are queued, not sent on the spot. If the gateway is down they wait and are
        retried rather than being lost.
      </p>
    </div>
  );
};
