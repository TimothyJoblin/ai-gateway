import { X } from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
} from "react";
import { useAction } from "../hooks.js";

type DialogProps = {
  readonly title: string;
  readonly onClose: () => void;
  /** False for a dialog that only its own button may close. */
  readonly dismissable?: boolean;
  readonly children: ReactNode;
};

export function Dialog({
  title,
  onClose,
  dismissable = true,
  children,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (dismissable) onClose();
      }}
    >
      <header className="dialog-head">
        <h2 id={titleId}>{title}</h2>
        {dismissable && (
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </header>
      {children}
    </dialog>
  );
}

type FormDialogProps = {
  readonly title: string;
  readonly submit: string;
  readonly danger?: boolean;
  readonly ready?: boolean;
  readonly onSubmit: () => Promise<void>;
  readonly onClose: () => void;
  readonly children: ReactNode;
};

/** A dialog that makes one change, then closes. Errors stay inside it. */
export function FormDialog({
  title,
  submit,
  danger = false,
  ready = true,
  onSubmit,
  onClose,
  children,
}: FormDialogProps) {
  const { busy, error, run } = useAction();
  const send = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await onSubmit();
      onClose();
    });
  };
  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={send}>
        <div className="dialog-body">{children}</div>
        <ErrorNote message={error} />
        <footer className="dialog-foot">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className={`button ${danger ? "button-danger" : "button-primary"}`}
            disabled={busy || !ready}
          >
            {submit}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

export function ErrorNote({
  message,
}: {
  readonly message: string | undefined;
}) {
  return message === undefined ? null : (
    <p className="error" role="alert">
      {message}
    </p>
  );
}
