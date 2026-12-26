"use client";

import { useState } from "react";
import { z } from "zod";
import { callBe, errorMessage } from "@/lib/be-client";
import { SheetPartsSchema, type Sheet } from "@/lib/templates";
import { jsonBody } from "@/lib/use-load";
import { Modal } from "../../_components/modal";
import { button, field, Problem } from "../../_components/ui";
import { ModelPicker } from "../../writing/_components/model-picker";
import { SaveButtons, useSaveTemplate } from "./save-template";

const DraftSchema = SheetPartsSchema.extend({ products: z.array(z.string()) });
type Part = keyof z.infer<typeof SheetPartsSchema>;
const PARTS: { id: Part; label: string; hint: string; rows: number }[] = [
  { id: "aliases", label: "Tên gọi trong từ khóa", hint: "Từ khóa có một trong các tên này thì bài dùng phiếu.", rows: 3 },
  { id: "specs", label: "Thông số phải nêu", hint: "Chỉ ghi tên thông số. Giá trị AI lấy từ trang sản phẩm.", rows: 5 },
  { id: "questions", label: "Khách hay hỏi", hint: "Được ưu tiên cho phần câu hỏi thường gặp.", rows: 4 },
  { id: "mistakes", label: "Không được viết sai", hint: "Ghi luôn điều đúng, ví dụ: 100 yard khoảng 91 m.", rows: 4 },
];
const toLines = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean);
const toText = (parts: Record<Part, string[]>) =>
  Object.fromEntries(PARTS.map(({ id }) => [id, parts[id].join("\n")])) as Record<Part, string>;

export function SheetForm({ sheet, onDone, onClose }: { sheet: Sheet | null; onDone: () => void; onClose: () => void }) {
  const [name, setName] = useState(sheet?.name ?? "");
  const [texts, setTexts] = useState(() => toText(sheet ?? { aliases: [], specs: [], questions: [], mistakes: [] }));
  const [drafting, setDrafting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const { saving, error, save } = useSaveTemplate("sheets", onDone);

  async function draft() {
    if (Object.values(texts).some((text) => text.trim()) && !window.confirm("Thay phần đang có bằng bản nháp của AI?")) return;
    setDrafting(true);
    setProblem(null);
    setNote(null);
    try {
      const made = await callBe(DraftSchema, "writing/templates/sheets/generate", jsonBody("POST", { name: name.trim() }));
      setTexts(toText(made));
      setNote(made.products.length > 0
        ? `Nháp từ ${made.products.length} trang sản phẩm: ${made.products.join(", ")}. Đọc lại rồi bấm Lưu.`
        : "Website chưa có sản phẩm này nên AI soạn theo kiến thức chung. Kiểm tra kỹ rồi bấm Lưu.");
    } catch (cause) {
      setProblem(errorMessage(cause));
    } finally {
      setDrafting(false);
    }
  }

  return (
    <Modal wide title={sheet ? `Phiếu ${sheet.name}` : "Thêm phiếu sản phẩm"} description="Mỗi dòng một ý." onClose={onClose}>
      <form className="mt-4 flex flex-col gap-3" onSubmit={(event) => {
        event.preventDefault();
        void save({ name, ...Object.fromEntries(PARTS.map(({ id }) => [id, toLines(texts[id])])), ...(sheet && { id: sheet.id }) });
      }}>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Loại hàng
          <input className={field} value={name} maxLength={80} required placeholder="Ví dụ: dây đai nhựa" onChange={(event) => setName(event.target.value)} />
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <ModelPicker label="AI soạn nháp" disabled={drafting} />
          <button type="button" className={button} disabled={drafting || !name.trim()} onClick={() => void draft()}>
            {drafting && <span className="spinner" aria-hidden="true" />}
            {drafting ? "Đang đọc trang sản phẩm…" : "Soạn nháp từ hupuna.com"}
          </button>
        </div>
        {note && <p role="status" className="text-sm text-muted">{note}</p>}
        {problem && <Problem message={problem} retry={() => void draft()} />}
        {PARTS.map(({ id, label, hint, rows }) => (
          <label key={id} className="flex flex-col gap-1 text-sm font-medium">
            {label}
            <textarea className={field} rows={rows} value={texts[id]} disabled={drafting} onChange={(event) => setTexts({ ...texts, [id]: event.target.value })} />
            <span className="text-xs font-normal text-muted">{hint}</span>
          </label>
        ))}
        <SaveButtons saving={saving} error={error} disabled={drafting} onClose={onClose} />
      </form>
    </Modal>
  );
}
