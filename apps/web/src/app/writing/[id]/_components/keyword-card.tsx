"use client"; // the article's keyword set: chips the user can drop or add before planning

import type { KeywordItem, OutlineDoc } from "@seo/shared";
import { useState } from "react";
import { field } from "../../../_components/ui";
import { addKeyword, KEYWORD_GROUPS, removeKeyword } from "../_utils/keyword-set";

const SOURCE_LABEL: Record<KeywordItem["source"], string> = {
  seed: "gốc",
  paa: "PAA",
  suggest: "gợi ý tìm",
  competitor: "đối thủ",
  heading: "heading đối thủ",
  ai: "AI",
  user: "bạn thêm",
};

type Props = {
  doc: OutlineDoc;
  change: (next: OutlineDoc) => void;
};

export function KeywordCard({ doc, change }: Props) {
  const set = doc.brief.keywordSet;
  const edit = (next: OutlineDoc["brief"]["keywordSet"]) => change({ ...doc, brief: { ...doc.brief, keywordSet: next } });

  return (
    <section className="card flex flex-col gap-3">
      <h2 className="font-semibold">Bộ từ khóa của bài</h2>
      <p className="text-sm text-muted">Bấm ✕ để bỏ, gõ rồi Enter để thêm. Thay đổi có hiệu lực ở lần lập dàn ý kế tiếp.</p>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">Chính và phụ</span>
        <span className="chip">
          {doc.outline.focusKeyword} <span className="text-muted">· chính</span>
        </span>
        {doc.brief.secondaryKeywords.map((k) => (
          <span key={k} className="chip">
            {k} <span className="text-muted">· phụ</span>
          </span>
        ))}
        {doc.brief.secondaryKeywords.length === 0 && <span className="text-muted">Chưa có từ khóa phụ.</span>}
      </div>

      {KEYWORD_GROUPS.map((group) => (
        <KeywordGroupRow
          key={group.id}
          label={group.label}
          max={group.max}
          items={set[group.id]}
          add={(keyword) => edit(addKeyword(set, group.id, keyword))}
          remove={(keyword) => edit(removeKeyword(set, group.id, keyword))}
        />
      ))}
    </section>
  );
}

function KeywordGroupRow({
  label,
  max,
  items,
  add,
  remove,
}: {
  label: string;
  max: number;
  items: KeywordItem[];
  add: (keyword: string) => void;
  remove: (keyword: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const submit = () => {
    add(draft);
    setDraft("");
  };

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-medium">{label}</span>
      <span className="text-muted">
        {items.length}/{max}
      </span>
      {items.map((item) => (
        <span key={item.keyword} className="chip">
          <button type="button" className="cursor-pointer" title="Bấm để bỏ" onClick={() => remove(item.keyword)}>
            {item.keyword} ✕
          </button>{" "}
          <span className="text-muted">
            · {SOURCE_LABEL[item.source]}
            {item.volume !== null && ` · ${item.volume.toLocaleString("vi-VN")}/tháng`}
          </span>
        </span>
      ))}
      {items.length < max && (
        <input
          type="text"
          aria-label={`Thêm ${label.toLowerCase()}`}
          className={field}
          placeholder="Gõ rồi Enter"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={submit}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            submit();
          }}
        />
      )}
    </div>
  );
}
