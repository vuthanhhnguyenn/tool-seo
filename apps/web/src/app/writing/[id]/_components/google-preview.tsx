"use client"; // the Google result card; "Sửa" opens the title, meta, slug and H1 fields

import { useState } from "react";
import { button } from "../../../_components/ui";
import { googlePreview } from "../_utils/google-preview";

const HOST = process.env.NEXT_PUBLIC_SITE_HOST ?? "hupuna.com";

type Props = { title: string; meta: string; slug: string; children: React.ReactNode; expanded?: boolean; onExpand?: (value: boolean) => void };

export function GooglePreview({ title, meta, slug, children, expanded, onExpand }: Props) {
  const [local, setLocal] = useState(false);
  const open = expanded ?? local;
  const setOpen = onExpand ?? setLocal;
  const shown = googlePreview({ title, meta, slug, host: HOST });
  return (
    <div className="reading-preview flex flex-col gap-3 rounded-lg border border-line p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-xs text-muted">Xem trước trên Google</p>
          <p className="truncate text-xs text-muted" title={shown.url}>
            {shown.url}
          </p>
          <p className="text-lg leading-snug text-accent break-words">{shown.title || "Chưa có title"}</p>
          <p className="text-sm text-muted break-words">{shown.meta || "Chưa có meta description"}</p>
        </div>
        <button type="button" className={`${button} whitespace-nowrap`} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Thu gọn" : "Sửa"}
        </button>
      </div>
      {open && <div className="flex flex-col gap-4 border-t border-line pt-3">{children}</div>}
    </div>
  );
}
