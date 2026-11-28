import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ImageUp, Trash2 } from 'lucide-react';
import { can } from '@bpa/shared';
import { ApiError, api } from '../../lib/api-client';
import { useAuth } from '../../lib/auth-store';
import { useRefreshBranding } from '../../hooks/useBranding';
import { fieldErrorsOf, messageOf } from '../../hooks/useMaster';
import { FormAlert, TextField } from '../../components/FormField';
import { BrandMark } from '../../components/BrandMark';
import { ConfirmDialog } from '../../components/Modal';
import { toast } from '../../components/Toasts';

interface Company {
  name: string;
  legalName: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  logoUrl: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  gstin: string | null;
  pan: string | null;
  drugLicenceNo: string | null;
  fiscalYearStartMonth: number;
}

const blank = (c?: Company) => ({
  name: c?.name ?? '',
  legalName: c?.legalName ?? '',
  email: c?.email ?? '',
  phone: c?.phone ?? '',
  website: c?.website ?? '',
  addressLine1: c?.addressLine1 ?? '',
  addressLine2: c?.addressLine2 ?? '',
  city: c?.city ?? '',
  state: c?.state ?? '',
  pincode: c?.pincode ?? '',
  gstin: c?.gstin ?? '',
  pan: c?.pan ?? '',
  drugLicenceNo: c?.drugLicenceNo ?? '',
});

export const CompanyPanel = () => {
  const user = useAuth((s) => s.user)!;
  const mayEdit = can(user.permissions, user.isSuperAdmin, 'company_settings:update');
  const qc = useQueryClient();
  const refreshBranding = useRefreshBranding();
  const fileRef = useRef<HTMLInputElement>(null);
  const [removeLogoOpen, setRemoveLogoOpen] = useState(false);

  const query = useQuery({
    queryKey: ['/settings/company'],
    queryFn: () => api.get<Company>('/settings/company'),
  });

  const [form, setForm] = useState(() => blank());

  // Fills the form once the agency's own details arrive, and again after a save.
  useEffect(() => {
    if (query.data) setForm(blank(query.data));
  }, [query.data]);

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['/settings/company'] });
    refreshBranding();
  };

  const save = useMutation({
    mutationFn: (body: unknown) => api.put<Company>('/settings/company', body),
    onSuccess: () => {
      invalidate();
      toast.success('Agency details saved');
    },
  });

  /**
   * The logo goes up as multipart, so it cannot use the JSON api-client. `fetch` directly,
   * with the same credentials and the access token the client holds.
   */
  const uploadLogo = useMutation({
    mutationFn: async (file: File) => {
      const body = new FormData();
      body.append('logo', file);
      const res = await fetch('/api/v1/settings/logo', {
        method: 'POST',
        credentials: 'include',
        headers: api.authHeader(),
        body,
      });
      const json = (await res.json()) as
        | { success: true; data: { logoUrl: string } }
        | { success: false; error: { message: string } };
      if (!res.ok || json.success === false) {
        throw new ApiError(res.status, json.success === false ? json.error.message : 'Upload failed');
      }
      return json.data;
    },
    onSuccess: () => {
      invalidate();
      toast.success('Logo updated');
    },
    onError: (err) => toast.error(messageOf(err, 'Could not upload the logo')),
  });

  const removeLogo = useMutation({
    mutationFn: () => api.delete<{ logoUrl: null }>('/settings/logo'),
    onSuccess: () => {
      invalidate();
      setRemoveLogoOpen(false);
      toast.success('Logo removed');
    },
  });

  const fields = fieldErrorsOf(save.error);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void save.mutateAsync(form).catch(() => {
      /* field errors are rendered */
    });
  };

  if (query.isPending) {
    return (
      <div className="card card-border bg-base-100">
        <div className="card-body gap-3">
          <div className="skeleton h-6 w-48" />
          <div className="skeleton h-10 w-full" />
          <div className="skeleton h-10 w-full" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* ------------------------------------------------------------- logo */}
      <div className="card card-border bg-base-100">
        <div className="card-body gap-4">
          <div>
            <h2 className="card-title text-base">Logo</h2>
            <p className="text-xs opacity-60">
              Shown in the sidebar and on the sign-in page. PNG, JPG, WebP or SVG, under 2 MB.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <BrandMark name={query.data?.name} logoUrl={query.data?.logoUrl} size="lg" />

            <div className="flex flex-wrap gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) uploadLogo.mutate(file);
                  // Reset, so choosing the same file again still fires a change event.
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                className="btn btn-sm"
                disabled={!mayEdit || uploadLogo.isPending}
                onClick={() => fileRef.current?.click()}
              >
                {uploadLogo.isPending ? (
                  <span className="loading loading-spinner loading-xs" />
                ) : (
                  <ImageUp className="size-4" />
                )}
                {query.data?.logoUrl ? 'Replace logo' : 'Upload logo'}
              </button>

              {query.data?.logoUrl && mayEdit && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm text-error"
                  onClick={() => setRemoveLogoOpen(true)}
                >
                  <Trash2 className="size-4" />
                  Remove
                </button>
              )}
            </div>
          </div>

          {!query.data?.logoUrl && (
            <p className="text-xs opacity-60">
              Without a logo the panel shows the agency&rsquo;s initials, which is a perfectly
              good placeholder — upload one when you have it.
            </p>
          )}
        </div>
      </div>

      {/* ------------------------------------------------------------- details */}
      <div className="card card-border bg-base-100">
        <form onSubmit={onSubmit} className="card-body gap-4" noValidate>
          <div>
            <h2 className="card-title text-base">Agency details</h2>
            <p className="text-xs opacity-60">
              The name here is what appears across the panel and in every WhatsApp message.
            </p>
          </div>

          {save.isError && Object.keys(fields).length === 0 && (
            <FormAlert tone="error">{messageOf(save.error)}</FormAlert>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label="Agency name"
              required
              disabled={!mayEdit}
              value={form.name}
              error={fields.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <TextField
              label="Legal name"
              hint="If it differs from the trading name."
              disabled={!mayEdit}
              value={form.legalName}
              error={fields.legalName}
              onChange={(e) => setForm({ ...form, legalName: e.target.value })}
            />
            <TextField
              label="Phone"
              type="tel"
              disabled={!mayEdit}
              value={form.phone}
              error={fields.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
            <TextField
              label="Email"
              type="email"
              disabled={!mayEdit}
              value={form.email}
              error={fields.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />

            <div className="sm:col-span-2">
              <TextField
                label="Address"
                disabled={!mayEdit}
                value={form.addressLine1}
                error={fields.addressLine1}
                onChange={(e) => setForm({ ...form, addressLine1: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <TextField
                label="Address line 2"
                disabled={!mayEdit}
                value={form.addressLine2}
                error={fields.addressLine2}
                onChange={(e) => setForm({ ...form, addressLine2: e.target.value })}
              />
            </div>

            <TextField
              label="City"
              disabled={!mayEdit}
              value={form.city}
              error={fields.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
            />
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="State"
                disabled={!mayEdit}
                value={form.state}
                error={fields.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
              />
              <TextField
                label="Pincode"
                inputMode="numeric"
                disabled={!mayEdit}
                value={form.pincode}
                error={fields.pincode}
                onChange={(e) => setForm({ ...form, pincode: e.target.value })}
              />
            </div>

            <TextField
              label="GSTIN"
              hint="15 characters. Checked, because a wrong one on an invoice is your problem."
              disabled={!mayEdit}
              value={form.gstin}
              error={fields.gstin}
              onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
            />
            <TextField
              label="PAN"
              disabled={!mayEdit}
              value={form.pan}
              error={fields.pan}
              onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })}
            />

            <TextField
              label="Drug licence number"
              disabled={!mayEdit}
              value={form.drugLicenceNo}
              error={fields.drugLicenceNo}
              onChange={(e) => setForm({ ...form, drugLicenceNo: e.target.value })}
            />
            <TextField
              label="Website"
              disabled={!mayEdit}
              value={form.website}
              error={fields.website}
              onChange={(e) => setForm({ ...form, website: e.target.value })}
            />
          </div>

          {mayEdit && (
            <div className="card-actions justify-end">
              <button type="submit" className="btn btn-primary btn-sm" disabled={save.isPending}>
                {save.isPending && <span className="loading loading-spinner loading-xs" />}
                Save details
              </button>
            </div>
          )}
        </form>
      </div>

      <ConfirmDialog
        open={removeLogoOpen}
        title="Remove the logo?"
        confirmLabel="Remove logo"
        message="The panel will show the agency's initials instead. You can upload a new one at any time."
        busy={removeLogo.isPending}
        onConfirm={() => removeLogo.mutate()}
        onClose={() => setRemoveLogoOpen(false)}
      />
    </div>
  );
};
