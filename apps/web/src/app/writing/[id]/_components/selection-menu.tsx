"use client"; // asks the AI to rewrite the selected passage, or the whole part when nothing is selected

import { useState } from "react";
import { button, field, primary } from "../../../_components/ui";
import { DiffView } from "./diff-view";

export type EditAction = "shorter" | "longer" | "simpler" | "natural" | "custom";

const ACTIONS: [Exclude<EditAction, "custom">, string][] = [
  ["shorter", "Ngắn lại"],
  ["longer", "Dài hơn"],
  ["simpler", "Dễ hiểu hơn"],
  ["natural", "Tự nhiên hơn"],
];

export type Preview = { text: string; done: boolean };

type Props = {
  selection: string;
  preview: Preview | null;
  before: string;
  busy: boolean;
  ask: (action: EditAction, instruction: string | null) => void;
  accept: () => void;
  discard: () => void;
};

export function SelectionMenu({ selection, preview, before, busy, ask, accept, discard }: Props) {
  const [custom, setCustom] = useState("");

  return (
    <div className="flex flex-col gap-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{selection ? `Sửa đoạn đang bôi đen (${selection.length} ký tự):` : "AI sửa cả mục:"}</span>
        {ACTIONS.map(([action, label]) => (
          <button key={action} type="button" className={button} disabled={busy} onClick={() => ask(action, null)}>
            {label}
          </button>
        ))}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (custom.trim()) ask("custom", custom.trim());
        }}
      >
        <input type="text" maxLength={1000} aria-label="Yêu cầu riêng cho AI" className={`${field} flex-1`} placeholder="Yêu cầu khác, ví dụ: thêm bước đo thùng" value={custom} onChange={(e) => setCustom(e.target.value)} />
        <button type="submit" className={button} disabled={busy || !custom.trim()}>
          Gửi
        </button>
      </form>
      {preview && !preview.done && <p className="rounded-lg border border-line bg-raised p-3 whitespace-pre-wrap">{!preview.text && <span className="spinner" aria-hidden="true" />}{preview.text || "AI đang viết…"}</p>}
      {preview?.done && (
        <>
          <p className="font-medium">Đề xuất của AI (chưa lưu)</p>
          <DiffView before={before} after={preview.text} />
          <div className="flex gap-2">
            <button type="button" className={primary} onClick={accept}>
              Nhận
            </button>
            <button type="button" className={button} onClick={discard}>
              Bỏ
            </button>
          </div>
        </>
      )}
    </div>
  );
}
