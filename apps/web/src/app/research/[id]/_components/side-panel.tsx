"use client"; // right-hand panel; a native dialog gives focus trapping and Esc

import { useEffect, useRef } from "react";
import { button } from "../../../_components/ui";

export function SidePanel({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);

  return (
    // A click whose target is the dialog itself landed on the backdrop.
    <dialog ref={ref} className="panel" aria-label={title} onClose={close} onClick={(e) => e.target === ref.current && close()}>
      <div className="flex min-h-full flex-col gap-5 p-5 text-sm">
        <header className="flex items-start justify-between gap-3">
          <h2 className="text-base font-semibold break-words">{title}</h2>
          <button type="button" className={button} onClick={close}>
            Đóng
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
