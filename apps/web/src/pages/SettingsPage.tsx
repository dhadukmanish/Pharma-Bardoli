/**
 * Settings — the agency's own details, its logo, invoice numbering, and WhatsApp.
 *
 * The tab lives in the URL (`?tab=whatsapp`) so a reload or a shared link lands in the
 * same place, the same way Account Master works.
 */

import { type FormEvent, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, MessageCircle, ReceiptIndianRupee } from 'lucide-react';
import { can } from '@bpa/shared';
import { api } from '../lib/api-client';
import { useAuth } from '../lib/auth-store';
import { fieldErrorsOf, messageOf } from '../hooks/useMaster';
import { FormAlert, TextField } from '../components/FormField';
import { toast } from '../components/Toasts';
import { CompanyPanel } from './settings/CompanyPanel';
import { WhatsAppPanel } from './settings/WhatsAppPanel';

type TabKey = 'company' | 'sales' | 'whatsapp';

interface SalesSettings {
  invoicePrefix: string;
  invoicePadTo: number;
  allowNetRateOverride: boolean;
  defaultQty: number;
}

const SalesPanel = () => {
  const user = useAuth((s) => s.user)!;
  const mayManage = can(user.permissions, user.isSuperAdmin, 'company_settings:manage');
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['/settings/sales'],
    queryFn: () => api.get<SalesSettings>('/settings/sales'),
  });

  const [form, setForm] = useState<SalesSettings>({
    invoicePrefix: 'INV',
    invoicePadTo: 4,
    allowNetRateOverride: true,
    defaultQty: 10,
  });

  useEffect(() => {
    if (query.data) setForm(query.data);
  }, [query.data]);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      api.put<{
        settings: SalesSettings;
        prefixChanged: boolean;
        existingSequences: Array<{ prefix: string; fiscalYear: string; nextValue: number }>;
      }>('/settings/sales', body),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['/settings/sales'] });
      toast.success('Sales settings saved');
      if (res.prefixChanged) {
        // Changing the prefix starts a fresh sequence at 1 - worth saying, because the
        // agency would otherwise meet a second "-0001" and assume something broke.
        toast.info(
          `Invoices will now be numbered ${res.settings.invoicePrefix}-… and that prefix starts again from 1. Issued invoices keep their numbers.`,
        );
      }
    },
  });

  const fields = fieldErrorsOf(save.error);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void save.mutateAsync(form).catch(() => {});
  };

  const sample = `${form.invoicePrefix || 'INV'}-2026-27-${String(1).padStart(form.invoicePadTo || 4, '0')}`;

  return (
    <div className="card card-border bg-base-100">
      <form onSubmit={onSubmit} className="card-body gap-4" noValidate>
        <div>
          <h2 className="card-title text-base">Invoices &amp; sales entry</h2>
          <p className="text-xs opacity-60">
            How invoices are numbered, and what the sales form does by default.
          </p>
        </div>

        {save.isError && Object.keys(fields).length === 0 && (
          <FormAlert tone="error">{messageOf(save.error)}</FormAlert>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label="Invoice prefix"
            required
            disabled={!mayManage}
            hint="Letters, digits and dashes."
            value={form.invoicePrefix}
            error={fields.invoicePrefix}
            onChange={(e) => setForm({ ...form, invoicePrefix: e.target.value.toUpperCase() })}
          />
          <TextField
            label="Number width"
            type="number"
            min={1}
            max={10}
            disabled={!mayManage}
            hint={`Looks like ${sample}`}
            value={String(form.invoicePadTo)}
            error={fields.invoicePadTo}
            onChange={(e) => setForm({ ...form, invoicePadTo: Number(e.target.value) })}
          />
          <TextField
            label="Default quantity"
            type="number"
            min={1}
            disabled={!mayManage}
            hint="What a new sales line starts at."
            value={String(form.defaultQty)}
            error={fields.defaultQty}
            onChange={(e) => setForm({ ...form, defaultQty: Number(e.target.value) })}
          />
        </div>

        <label className="flex cursor-pointer items-start gap-3 rounded-box border border-base-300 p-3">
          <input
            type="checkbox"
            className="toggle toggle-primary toggle-sm mt-0.5"
            disabled={!mayManage}
            checked={form.allowNetRateOverride}
            onChange={(e) => setForm({ ...form, allowNetRateOverride: e.target.checked })}
          />
          <span>
            <span className="block text-sm font-medium">Allow the net rate to be edited</span>
            <span className="block text-xs opacity-60">
              On a sales line. The rate still cannot go above the medicine&rsquo;s MRP.
            </span>
          </span>
        </label>

        {mayManage && (
          <div className="card-actions justify-end">
            <button type="submit" className="btn btn-primary btn-sm" disabled={save.isPending}>
              {save.isPending && <span className="loading loading-spinner loading-xs" />}
              Save
            </button>
          </div>
        )}
      </form>
    </div>
  );
};

export const SettingsPage = () => {
  const user = useAuth((s) => s.user)!;
  const [params, setParams] = useSearchParams();

  const tabs: Array<{ key: TabKey; label: string; icon: typeof Building2 }> = [
    { key: 'company', label: 'Company & logo', icon: Building2 },
    { key: 'sales', label: 'Invoices', icon: ReceiptIndianRupee },
    ...(can(user.permissions, user.isSuperAdmin, 'whatsapp:view')
      ? [{ key: 'whatsapp' as const, label: 'WhatsApp', icon: MessageCircle }]
      : []),
  ];

  const requested = params.get('tab') as TabKey | null;
  const active = tabs.some((t) => t.key === requested) ? requested! : 'company';

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">Settings</h1>
        <p className="text-sm opacity-60">
          Everything the panel shows about the agency is set here — nothing is fixed in the
          code.
        </p>
      </div>

      <div role="tablist" className="tabs tabs-box w-fit">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              role="tab"
              type="button"
              aria-selected={active === t.key}
              onClick={() => setParams({ tab: t.key }, { replace: true })}
              className={`tab gap-1.5 ${active === t.key ? 'tab-active' : ''}`}
            >
              <Icon className="size-4" />
              <span className="hidden sm:inline">{t.label}</span>
            </button>
          );
        })}
      </div>

      {active === 'company' && <CompanyPanel />}
      {active === 'sales' && <SalesPanel />}
      {active === 'whatsapp' && <WhatsAppPanel />}
    </div>
  );
};
