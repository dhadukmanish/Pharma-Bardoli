/**
 * A searchable picker, for the doctor and medicine fields on the sales form.
 *
 * This is the one component daisyUI cannot supply: it gives the dropdown *classes* but no
 * behaviour, and a plain `<select>` with several hundred medicines in it is unusable - the
 * agency types "augm", not scrolls. Rather than pull in a combobox library for one
 * control, the keyboard and filtering logic is here, over daisyUI's own classes.
 *
 * What it has to get right, and does:
 *   - type to filter, arrow keys to move, Enter to choose, Escape to close
 *   - the active option is scrolled into view, so holding ArrowDown works
 *   - `aria-activedescendant` on a `combobox`/`listbox` pair, so a screen reader follows
 *   - a click outside closes it; blur alone would fire before the click registers
 */

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface ComboOption {
  value: string;
  label: string;
  /** Second line - a clinic, a packing size. Also searched. */
  hint?: string;
  /** Right-aligned, e.g. a rate. Not searched. */
  trailing?: string;
}

interface ComboboxProps {
  label: string;
  options: ComboOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string;
  hint?: string;
  required?: boolean;
  disabled?: boolean;
  emptyText?: string;
}

export const Combobox = ({
  label,
  options,
  value,
  onChange,
  placeholder = 'Search…',
  error,
  hint,
  required,
  disabled,
  emptyText = 'Nothing matches',
}: ComboboxProps) => {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const selected = options.find((o) => o.value === value) ?? null;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) || (o.hint ?? '').toLowerCase().includes(q),
    );
  }, [options, query]);

  // Clamp rather than reset: narrowing the list should not jump the highlight to the top
  // while someone is arrowing through it.
  useEffect(() => {
    setActive((a) => Math.min(a, Math.max(0, filtered.length - 1)));
  }, [filtered.length]);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
    else setQuery('');
  }, [open]);

  // Keeps the highlighted row visible when moving by keyboard past the visible window.
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const choose = (optionValue: string) => {
    onChange(optionValue);
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const option = filtered[active];
      if (option) choose(option.value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <div className="w-full" ref={wrapRef}>
      <label className="label" htmlFor={`${id}-button`}>
        <span className="text-sm font-medium">
          {label}
          {required && <span className="ml-0.5 text-error">*</span>}
        </span>
      </label>

      <div className="relative">
        <button
          id={`${id}-button`}
          type="button"
          disabled={disabled}
          onClick={() => setOpen((v) => !v)}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`input w-full justify-between text-left font-normal ${error ? 'input-error' : ''}`}
        >
          <span className={`truncate ${selected ? '' : 'opacity-50'}`}>
            {selected ? selected.label : placeholder}
          </span>
          <ChevronDown className="size-4 shrink-0 opacity-50" />
        </button>

        {open && (
          <div className="absolute left-0 right-0 top-full z-50 mt-1 rounded-box border border-base-300 bg-base-100 shadow-lg">
            <div className="border-b border-base-300 p-2">
              <label className="input input-sm w-full">
                <Search className="size-4 opacity-50" />
                <input
                  ref={inputRef}
                  type="text"
                  role="combobox"
                  aria-expanded
                  aria-controls={`${id}-list`}
                  aria-autocomplete="list"
                  aria-activedescendant={
                    filtered[active] ? `${id}-opt-${filtered[active].value}` : undefined
                  }
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={onKeyDown}
                  placeholder={placeholder}
                />
              </label>
            </div>

            <ul
              id={`${id}-list`}
              ref={listRef}
              role="listbox"
              className="menu max-h-64 w-full flex-nowrap overflow-y-auto p-1"
            >
              {filtered.length === 0 && (
                <li className="px-3 py-4 text-center text-xs opacity-60">{emptyText}</li>
              )}

              {filtered.map((o, i) => (
                <li key={o.value}>
                  <button
                    id={`${id}-opt-${o.value}`}
                    type="button"
                    role="option"
                    aria-selected={o.value === value}
                    data-active={i === active}
                    // `onMouseDown`, not `onClick`: the document mousedown listener above
                    // would otherwise close the list before a click could land.
                    onMouseDown={(e) => {
                      e.preventDefault();
                      choose(o.value);
                    }}
                    onMouseEnter={() => setActive(i)}
                    className={`flex w-full items-center gap-2 ${i === active ? 'menu-active' : ''}`}
                  >
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block truncate text-sm">{o.label}</span>
                      {o.hint && <span className="block truncate text-xs opacity-60">{o.hint}</span>}
                    </span>
                    {o.trailing && (
                      <span className="numeric shrink-0 text-xs opacity-70">{o.trailing}</span>
                    )}
                    {o.value === value && <Check className="size-4 shrink-0 text-primary" />}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {error ? (
        <p id={`${id}-error`} className="mt-1 text-xs font-medium text-error">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1 text-xs opacity-60">
          {hint}
        </p>
      ) : null}
    </div>
  );
};
