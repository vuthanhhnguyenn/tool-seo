"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { TemplatesSchema, type Frame, type Sheet } from "@/lib/templates";
import { anything, useList } from "@/lib/use-load";
import { SlidingTabs } from "../../_components/sliding-tabs";
import { button, Card, EmptyState, primary, Problem, Spinner } from "../../_components/ui";
import { FrameForm } from "./frame-form";
import { SheetForm } from "./sheet-form";

type Editing = { kind: "frames"; item: Frame | null } | { kind: "sheets"; item: Sheet | null };
const PAGE_TYPE = { product: "Trang bán hàng", blog: "Bài kiến thức" } as const;

export function TemplatesView() {
  const wanted = useSearchParams().get("tab") === "sheets" ? "sheets" : "frames";
  const [tab, setTab] = useState<"frames" | "sheets">(wanted);
  const { data, error, reload } = useList(TemplatesSchema, "writing/templates");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function remove(kind: "frames" | "sheets", item: Frame | Sheet) {
    const question = item.builtIn
      ? `Đưa "${item.name}" về bản gốc? Phần bạn đã sửa sẽ mất.`
      : `Xóa "${item.name}"? ${kind === "frames" ? "Bài đang dùng khung này sẽ tự chọn khung khác." : "Bài viết sau sẽ không còn dùng phiếu này."}`;
    if (!window.confirm(question)) return;
    setProblem(null);
    try {
      await callBe(anything, `writing/templates/${kind}/${encodeURIComponent(item.id)}`, { method: "DELETE" });
      reload();
    } catch (cause) {
      setProblem(errorMessage(cause));
    }
  }
  const done = () => {
    setEditing(null);
    reload();
  };

  const row = (kind: "frames" | "sheets", item: Frame | Sheet, about: string, onEdit: () => void) => (
    <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line py-3 first:border-t-0">
      <div className="min-w-0 flex-1 basis-56">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {item.name}
          {item.edited && <span className="rounded bg-raised px-1.5 py-0.5 text-xs font-normal">Đã sửa</span>}
          {!item.builtIn && <span className="rounded bg-raised px-1.5 py-0.5 text-xs font-normal">Tự thêm</span>}
        </p>
        <p className="text-sm text-muted">{about}</p>
      </div>
      <div className="flex gap-2">
        <button type="button" className={button} aria-label={`Sửa ${item.name}`} onClick={onEdit}>Sửa</button>
        {(item.edited || !item.builtIn) && (
          <button type="button" className={button} aria-label={`${item.builtIn ? "Về bản gốc" : "Xóa"} ${item.name}`} onClick={() => void remove(kind, item)}>
            {item.builtIn ? "Về bản gốc" : "Xóa"}
          </button>
        )}
      </div>
    </li>
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SlidingTabs className="w-full sm:max-w-md" label="Khung bài và phiếu sản phẩm" value={tab} onChange={setTab}
          tabs={[{ id: "frames", label: "Khung bài" }, { id: "sheets", label: "Phiếu sản phẩm" }]} />
        <button type="button" className={primary} onClick={() => setEditing({ kind: tab, item: null })}>
          {tab === "frames" ? "Thêm khung" : "Thêm phiếu"}
        </button>
      </div>
      {problem && <Problem message={problem} />}
      {error && <Problem message={error} retry={reload} />}
      {!data && !error && <Spinner label="Đang tải" />}
      {data && tab === "frames" && (["product", "blog"] as const).map((pageType) => (
        <Card key={pageType} title={PAGE_TYPE[pageType]}>
          <ul>{data.frames.filter((frame) => frame.pageType === pageType).map((frame) =>
            row("frames", frame, frame.example ? `Ví dụ từ khóa: ${frame.example}` : "Chọn tay khi viết bài", () => setEditing({ kind: "frames", item: frame })))}</ul>
        </Card>
      ))}
      {data && tab === "sheets" && (
        <Card title="Loại hàng">
          {data.sheets.length === 0 && <EmptyState title="Chưa có phiếu nào" description="Bấm Thêm phiếu để tạo phiếu đầu tiên." />}
          <ul>{data.sheets.map((sheet) =>
            row("sheets", sheet, `Dùng khi từ khóa có: ${(sheet.aliases.length > 0 ? sheet.aliases : [sheet.name.toLowerCase()]).slice(0, 5).join(", ")}`, () => setEditing({ kind: "sheets", item: sheet })))}</ul>
        </Card>
      )}
      {editing?.kind === "frames" && <FrameForm frame={editing.item} onDone={done} onClose={() => setEditing(null)} />}
      {editing?.kind === "sheets" && <SheetForm sheet={editing.item} onDone={done} onClose={() => setEditing(null)} />}
    </div>
  );
}
