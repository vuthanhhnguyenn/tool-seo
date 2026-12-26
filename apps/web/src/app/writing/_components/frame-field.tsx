"use client"; // which kind of article to write, and whether the tool knows the product of the keyword

import { ARTICLE_FRAMES, AUTO_FRAME, detectFrame } from "@seo/shared";
import Link from "next/link";
import { useEffect, useState } from "react";
import { callBe } from "@/lib/be-client";
import { SheetMatchSchema, TemplatesSchema } from "@/lib/templates";
import { useList } from "@/lib/use-load";
import { field } from "../../_components/ui";

type Kind = "blog" | "product";
type Option = { id: string; name: string; pageType: Kind };
const GROUPS: { kind: Kind; label: string }[] = [
  { kind: "product", label: "Trang bán hàng" },
  { kind: "blog", label: "Bài kiến thức" },
];

export function FrameField({ keyword, pageType, value, disabled, onChange }: {
  keyword: string;
  pageType: string;
  value: string;
  disabled?: boolean;
  /** Each frame belongs to one page type, so choosing one may change it. */
  onChange: (frame: string, pageType: Kind | null) => void;
}) {
  const { data } = useList(TemplatesSchema, "writing/templates");
  const options: Option[] = data?.frames ?? ARTICLE_FRAMES;
  const kind: Kind = pageType === "product" ? "product" : "blog";
  const chosen = options.find((option) => option.id === value && option.pageType === kind);
  const guess = detectFrame(keyword, pageType);
  const guessName = options.find((option) => option.id === guess.id)?.name ?? guess.name;
  // The keyword clearly asks for a page of the other type, such as a price list.
  const other = keyword.trim() && kind === "blog" ? detectFrame(keyword, "product") : null;
  const better = !chosen && (other?.id === "bao_gia" || other?.id === "dat_san_xuat") && guess.id === "kien_thuc" ? other : null;

  return (
    <div className="flex flex-col gap-1 text-sm">
      <label className="flex flex-col gap-1">
        <span className="font-medium">Khung bài</span>
        <select
          className={field}
          value={chosen?.id ?? AUTO_FRAME}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value, options.find((option) => option.id === event.target.value)?.pageType ?? null)}
        >
          <option value={AUTO_FRAME}>{keyword.trim() ? `Tự chọn: ${guessName}` : "Tự chọn theo từ khóa"}</option>
          {GROUPS.map((group) => (
            <optgroup key={group.kind} label={group.label}>
              {options.filter((option) => option.pageType === group.kind).map((option) => (
                <option key={option.id} value={option.id}>{option.name}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      {better && (
        <span className="text-xs text-muted">
          Từ khóa này hợp với trang bán hàng hơn.{" "}
          <button type="button" className="link" disabled={disabled} onClick={() => onChange(better.id, "product")}>Dùng khung {better.name}</button>
        </span>
      )}
    </div>
  );
}

/** Says which product sheet the article will follow, or offers to make one for a new product. */
export function SheetHint({ keyword }: { keyword: string }) {
  const [found, setFound] = useState<{ keyword: string; names: string[] } | null>(null);
  const now = keyword.trim();
  useEffect(() => {
    if (!now) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void callBe(SheetMatchSchema, `writing/templates/sheets/match?keyword=${encodeURIComponent(now.slice(0, 200))}`)
        .then(({ items }) => active && setFound({ keyword: now, names: items.map((item) => item.name) }))
        .catch(() => undefined); // only a hint
    }, 600);
    return () => { active = false; window.clearTimeout(timer); };
  }, [now]);
  if (!now || found?.keyword !== now) return null;
  return (
    <p className="text-xs text-muted">
      {found.names.length > 0 ? `Viết theo phiếu sản phẩm: ${found.names.join(", ")}. ` : "Chưa có phiếu sản phẩm nào cho từ khóa này. "}
      <Link href="/templates?tab=sheets" target="_blank" className="link">{found.names.length > 0 ? "Xem phiếu" : "Tạo phiếu"}</Link>
    </p>
  );
}
