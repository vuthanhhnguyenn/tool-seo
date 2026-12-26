"use client";

import { useEffect, useId, useRef } from "react";

/** One dialog for the whole tool: opens above everything, Escape or a click outside closes it. */
export function Modal({ title, description, wide, full, onClose, children }: { title: string; description?: React.ReactNode; wide?: boolean; /** Fills most of the screen; the content scrolls by itself. */ full?: boolean; onClose: () => void; children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const box = dialog.current;
    box?.showModal();
    return () => box?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className={`modal ${full ? "max-w-6xl" : wide ? "max-w-2xl" : "max-w-lg"}`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className={full ? "flex h-[calc(100dvh-4rem)] flex-col p-4 sm:p-6" : "p-6"}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg leading-snug">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng" className="-mr-2 -mt-1.5 grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-raised hover:text-text">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
