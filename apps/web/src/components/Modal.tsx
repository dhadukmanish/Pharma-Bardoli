/**
 * The dialog used for every create and edit form, and the confirmation used before every
 * delete.
 *
 * Built on the real `<dialog>` element rather than a div with a high z-index, because the
 * browser then gives us the things a hand-rolled modal always gets wrong: focus trapped
 * inside, Escape closing it, and the rest of the page genuinely inert to a screen reader.
 */

import { type ReactNode, useEffect, useRef } from 'react';
import { TriangleAlert, X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** Wider for a multi-column form. */
  size?: 'md' | 'lg';
}

export const Modal = ({
  open,
  title,
  description,
  onClose,
  children,
  footer,
  size = 'md',
}: ModalProps) => {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="modal modal-bottom sm:modal-middle"
      // Fires on Escape and on the backdrop, so one handler covers every way out.
      onClose={onClose}
      onCancel={onClose}
    >
      <div className={`modal-box ${size === 'lg' ? 'max-w-2xl' : 'max-w-md'}`}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-bold">{title}</h3>
            {description && <p className="mt-0.5 text-xs opacity-60">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn btn-ghost btn-sm btn-square"
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </div>

        {children}

        {footer && <div className="modal-action">{footer}</div>}
      </div>

      {/* daisyUI's backdrop form: a click outside submits it, which closes the dialog. */}
      <form method="dialog" className="modal-backdrop">
        <button type="submit" aria-label="Close">
          close
        </button>
      </form>
    </dialog>
  );
};

interface ConfirmProps {
  open: boolean;
  title: string;
  /** Say what will happen, in the agency's own terms - not "are you sure?". */
  message: ReactNode;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export const ConfirmDialog = ({
  open,
  title,
  message,
  confirmLabel = 'Remove',
  busy,
  onConfirm,
  onClose,
}: ConfirmProps) => (
  <Modal
    open={open}
    title={title}
    onClose={onClose}
    footer={
      <>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="btn btn-error btn-sm" onClick={onConfirm} disabled={busy}>
          {busy && <span className="loading loading-spinner loading-xs" />}
          {confirmLabel}
        </button>
      </>
    }
  >
    <div className="flex items-start gap-3">
      <TriangleAlert className="size-5 shrink-0 text-warning" />
      <div className="text-sm">{message}</div>
    </div>
  </Modal>
);
