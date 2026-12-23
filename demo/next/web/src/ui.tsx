import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { ApiError } from './api.ts';

export function PageHead({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        <p>{children}</p>
      </div>
      {action}
    </div>
  );
}

/** What to show instead of a table while it loads, or when the server refuses it. */
export function Pending({ error, onRetry }: { error: ApiError | undefined; onRetry: () => void }) {
  if (!error) return <p className="empty">Loading…</p>;
  if (error.status === 403) {
    return (
      <div className="empty" role="alert">
        <h2>You don’t have access to this page</h2>
        <p>
          The server answered 403 {error.code}. No role gives this account the permission, or the feature is closed.
        </p>
      </div>
    );
  }
  return (
    <div className="empty" role="alert">
      <h2>This page could not load</h2>
      <p>{error.message}</p>
      <button type="button" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

export function Refusal({ error }: { error: ApiError | null }) {
  if (!error) return null;
  return (
    <p className="refusal" role="alert">
      {error.message}
      <small>{error.status > 0 ? `${error.status} ${error.code}` : error.code}</small>
    </p>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="icon" aria-label="Close" onClick={onClose}>
          <X size={18} aria-hidden />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

/** Deleting cannot be undone, so the first press only asks. */
export function ConfirmButton({
  label,
  confirmLabel,
  disabled,
  onConfirm,
}: {
  label: string;
  confirmLabel: string;
  disabled: boolean;
  onConfirm: () => void;
}) {
  const [isAsking, setIsAsking] = useState(false);
  return (
    <button
      type="button"
      className={isAsking ? 'danger' : ''}
      disabled={disabled}
      onBlur={() => setIsAsking(false)}
      onClick={() => {
        setIsAsking(!isAsking);
        if (isAsking) onConfirm();
      }}
    >
      {isAsking ? confirmLabel : label}
    </button>
  );
}

const dateTime = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });
export const formatTime = (at: string) => dateTime.format(new Date(at));
