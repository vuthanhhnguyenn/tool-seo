"use client";

import { useState } from "react";
import type { Frame } from "@/lib/templates";
import { Modal } from "../../_components/modal";
import { field } from "../../_components/ui";
import { SaveButtons, useSaveTemplate } from "./save-template";

export function FrameForm({ frame, onDone, onClose }: { frame: Frame | null; onDone: () => void; onClose: () => void }) {
  const [draft, setDraft] = useState({ name: frame?.name ?? "", pageType: frame?.pageType ?? "blog", example: frame?.example ?? "", body: frame?.body ?? "" });
  const { saving, error, save } = useSaveTemplate("frames", onDone);
  return (
    <Modal wide title={frame ? `Khung ${frame.name}` : "Thêm khung bài"} description="Mỗi dòng đánh số là một phần bài phải có. Bài đã có dàn ý không đổi theo." onClose={onClose}>
      <form className="mt-4 flex flex-col gap-3" onSubmit={(event) => {
        event.preventDefault();
        void save({ ...draft, ...(frame && { id: frame.id }) });
      }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Tên khung
            <input className={field} value={draft.name} maxLength={80} required onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Dùng cho
            <select className={field} value={draft.pageType} disabled={frame?.builtIn} onChange={(event) => setDraft({ ...draft, pageType: event.target.value as Frame["pageType"] })}>
              <option value="blog">Bài kiến thức</option>
              <option value="product">Trang bán hàng</option>
            </select>
          </label>
        </div>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Ví dụ từ khóa (không bắt buộc)
          <input className={field} value={draft.example} maxLength={120} onChange={(event) => setDraft({ ...draft, example: event.target.value })} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Các phần của bài
          <textarea className={field} rows={14} value={draft.body} minLength={20} maxLength={6000} required
            placeholder={"Người đọc là ai, cần gì.\n1. Phần mở đầu trả lời thẳng câu hỏi.\n2. Phần tiếp theo…"}
            onChange={(event) => setDraft({ ...draft, body: event.target.value })} />
        </label>
        <SaveButtons saving={saving} error={error} onClose={onClose} />
      </form>
    </Modal>
  );
}
