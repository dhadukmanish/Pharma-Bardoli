/**
 * The form primitives the whole panel uses, so a validation error looks the same on the
 * login page as it will on the sales form.
 *
 * daisyUI gives the classes; the pieces here add what classes cannot: tying a label and
 * its error to the input with ids so a screen reader reads them, and `aria-invalid` so the
 * field is announced as wrong rather than only looking wrong.
 */

import {
  type InputHTMLAttributes,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  forwardRef,
  useId,
  useState,
} from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Info, TriangleAlert } from 'lucide-react';

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'className'> {
  label: string;
  /** The server's message for this field, from the API's `error.fields`. */
  error?: string;
  hint?: string;
  required?: boolean;
}

export const TextField = forwardRef<HTMLInputElement, FieldProps>(
  ({ label, error, hint, required, id, ...rest }, ref) => {
    const generated = useId();
    const fieldId = id ?? generated;
    const describedBy = error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined;

    return (
      <div className="w-full">
        <label className="label" htmlFor={fieldId}>
          <span className="text-sm font-medium">
            {label}
            {required && <span className="ml-0.5 text-error">*</span>}
          </span>
        </label>

        <input
          {...rest}
          ref={ref}
          id={fieldId}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`input w-full ${error ? 'input-error' : ''}`}
        />

        {error ? (
          <p id={`${fieldId}-error`} className="mt-1 text-xs font-medium text-error">
            {error}
          </p>
        ) : hint ? (
          <p id={`${fieldId}-hint`} className="mt-1 text-xs opacity-60">
            {hint}
          </p>
        ) : null}
      </div>
    );
  },
);
TextField.displayName = 'TextField';

/**
 * A password field with a reveal toggle. It resets to hidden on blur so a revealed
 * password is not left on screen when someone walks away from the counter.
 */
export const PasswordField = forwardRef<HTMLInputElement, FieldProps>(
  ({ label, error, hint, required, id, ...rest }, ref) => {
    const generated = useId();
    const fieldId = id ?? generated;
    const [shown, setShown] = useState(false);
    const describedBy = error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined;

    return (
      <div className="w-full">
        <label className="label" htmlFor={fieldId}>
          <span className="text-sm font-medium">
            {label}
            {required && <span className="ml-0.5 text-error">*</span>}
          </span>
        </label>

        <div className="relative">
          <input
            {...rest}
            ref={ref}
            id={fieldId}
            type={shown ? 'text' : 'password'}
            required={required}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            onBlur={(e) => {
              setShown(false);
              rest.onBlur?.(e);
            }}
            className={`input w-full pr-10 ${error ? 'input-error' : ''}`}
          />
          <button
            type="button"
            // Not in the tab order: tabbing from the password field should reach the
            // submit button, not a decoration.
            tabIndex={-1}
            onClick={() => setShown((v) => !v)}
            aria-label={shown ? 'Hide password' : 'Show password'}
            className="btn btn-ghost btn-sm btn-square absolute right-1 top-1/2 -translate-y-1/2"
          >
            {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>

        {error ? (
          <p id={`${fieldId}-error`} className="mt-1 text-xs font-medium text-error">
            {error}
          </p>
        ) : hint ? (
          <p id={`${fieldId}-hint`} className="mt-1 text-xs opacity-60">
            {hint}
          </p>
        ) : null}
      </div>
    );
  },
);
PasswordField.displayName = 'PasswordField';

interface SelectFieldProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className' | 'children'> {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  /** Shown as a disabled first option, so an unset select cannot be mistaken for a choice. */
  placeholder?: string;
  options: Array<{ value: string; label: string }>;
}

export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(
  ({ label, error, hint, required, placeholder, options, id, ...rest }, ref) => {
    const generated = useId();
    const fieldId = id ?? generated;
    const describedBy = error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined;

    return (
      <div className="w-full">
        <label className="label" htmlFor={fieldId}>
          <span className="text-sm font-medium">
            {label}
            {required && <span className="ml-0.5 text-error">*</span>}
          </span>
        </label>

        <select
          {...rest}
          ref={ref}
          id={fieldId}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`select w-full ${error ? 'select-error' : ''}`}
        >
          {placeholder && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>

        {error ? (
          <p id={`${fieldId}-error`} className="mt-1 text-xs font-medium text-error">
            {error}
          </p>
        ) : hint ? (
          <p id={`${fieldId}-hint`} className="mt-1 text-xs opacity-60">
            {hint}
          </p>
        ) : null}
      </div>
    );
  },
);
SelectField.displayName = 'SelectField';

interface TextareaFieldProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'className'> {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
}

export const TextareaField = forwardRef<HTMLTextAreaElement, TextareaFieldProps>(
  ({ label, error, hint, required, id, ...rest }, ref) => {
    const generated = useId();
    const fieldId = id ?? generated;
    const describedBy = error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined;

    return (
      <div className="w-full">
        <label className="label" htmlFor={fieldId}>
          <span className="text-sm font-medium">
            {label}
            {required && <span className="ml-0.5 text-error">*</span>}
          </span>
        </label>

        <textarea
          {...rest}
          ref={ref}
          id={fieldId}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`textarea w-full ${error ? 'textarea-error' : ''}`}
        />

        {error ? (
          <p id={`${fieldId}-error`} className="mt-1 text-xs font-medium text-error">
            {error}
          </p>
        ) : hint ? (
          <p id={`${fieldId}-hint`} className="mt-1 text-xs opacity-60">
            {hint}
          </p>
        ) : null}
      </div>
    );
  },
);
TextareaField.displayName = 'TextareaField';

export type AlertTone = 'error' | 'warning' | 'success' | 'info';

// Spelled out, not interpolated: Tailwind only generates classes it can see as literals.
const ALERT_CLASS: Record<AlertTone, string> = {
  error: 'alert alert-error alert-soft',
  warning: 'alert alert-warning alert-soft',
  success: 'alert alert-success alert-soft',
  info: 'alert alert-info alert-soft',
};

const ALERT_ICON: Record<AlertTone, typeof AlertCircle> = {
  error: AlertCircle,
  warning: TriangleAlert,
  success: CheckCircle2,
  info: Info,
};

export const FormAlert = ({
  tone = 'error',
  children,
}: {
  tone?: AlertTone;
  children: React.ReactNode;
}) => {
  const Icon = ALERT_ICON[tone];
  return (
    // `role="alert"` so the message is announced the moment it appears - a login failure
    // that is only visible is a login failure a screen reader user does not hear.
    <div role="alert" className={ALERT_CLASS[tone]}>
      <Icon className="size-5 shrink-0" />
      <span className="text-sm">{children}</span>
    </div>
  );
};
