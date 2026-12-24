"use client"; // Conversational AI assistant for Q&A and partial-patch editing of the written draft

import { DraftChatResponseSchema, type DraftDoc, type RuleReportDto } from "@seo/shared";
import { useEffect, useRef, useState } from "react";
import { callBe } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { readStoredAiModel } from "../../_components/model-picker";
import { ChatPanel, type ChangeGroup } from "./chat-panel";

const QUICK = [
  "Đánh giá bài này đã chuẩn SEO và tự nhiên chưa?",
  "Viết lại mở bài cuốn hút hơn",
  "Sửa các lỗi đang báo ở mục Kiểm tra",
  "Chỉnh giọng văn tự nhiên, bớt lặp từ",
];

function diffDraftGroups(before: DraftDoc, after: DraftDoc): ChangeGroup[] {
  const b = before.draft;
  const a = after.draft;
  const groups: ChangeGroup[] = [];

  const metaItems: ChangeGroup["items"] = [];
  if (a.title.trim() !== b.title.trim()) metaItems.push({ field: "Title SEO", before: b.title, after: a.title });
  if ((a.h1 ?? "").trim() !== (b.h1 ?? "").trim()) metaItems.push({ field: "Tiêu đề H1", before: b.h1 ?? "", after: a.h1 ?? "" });
  if (a.meta.trim() !== b.meta.trim()) metaItems.push({ field: "Meta description", before: b.meta, after: a.meta });
  if (a.slug.trim() !== b.slug.trim()) metaItems.push({ field: "Slug", before: b.slug, after: a.slug });
  if (metaItems.length > 0) {
    groups.push({ key: "meta", title: "Title SEO, H1, Meta & Slug", items: metaItems });
  }

  if (a.intro.trim() !== b.intro.trim()) {
    groups.push({
      key: "intro",
      title: "Mở bài (Sapo)",
      items: [{ field: "Nội dung mở bài", before: b.intro, after: a.intro }],
    });
  }

  const maxSec = Math.max(b.sections.length, a.sections.length);
  for (let i = 0; i < maxSec; i++) {
    const bs = b.sections[i];
    const as = a.sections[i];
    if (!bs || !as) continue;
    const secItems: ChangeGroup["items"] = [];
    if (bs.heading.trim() !== as.heading.trim()) {
      secItems.push({ field: "Tiêu đề mục", before: bs.heading, after: as.heading });
    }
    if (bs.text.trim() !== as.text.trim()) {
      secItems.push({ field: "Nội dung mục", before: bs.text, after: as.text });
    }
    if (secItems.length > 0) {
      groups.push({ key: `sec-${i}`, title: `Mục ${i + 1}: ${as.heading}`, items: secItems });
    }
  }

  const bFaq = before.faq.map((f) => `${f.question}\n${f.answer}`).join("\n---\n");
  const aFaq = after.faq.map((f) => `${f.question}\n${f.answer}`).join("\n---\n");
  if (bFaq !== aFaq) {
    groups.push({
      key: "faq",
      title: "Câu hỏi thường gặp (FAQ)",
      items: [
        {
          field: "FAQ",
          before: before.faq.map((f) => `• ${f.question}: ${f.answer}`).join("\n") || "(Trống)",
          after: after.faq.map((f) => `• ${f.question}: ${f.answer}`).join("\n") || "(Trống)",
        },
      ],
    });
  }

  return groups;
}

type Props = {
  articleId: number;
  doc: DraftDoc;
  disabled?: boolean;
  before: () => Promise<boolean>;
  accept: (proposal: DraftDoc, report: RuleReportDto | null) => void;
};

export function DraftChat({ articleId, doc, disabled, before, accept }: Props) {
  const [target, setTarget] = useState("");
  const current = useRef(doc);
  useEffect(() => { current.current = doc; }, [doc]);

  return (
    <ChatPanel
      storeKey={`draft-${articleId}`}
      subject="bài viết"
      quick={QUICK}
      placeholder="Hỏi hoặc nhờ sửa bài"
      disabled={disabled}
      scope={{
        value: target,
        onChange: setTarget,
        options: [
          { value: "", label: "Toàn bài" },
          { value: "Mở bài (Sapo)", label: "Mở bài" },
          ...doc.draft.sections.map((s, i) => ({ value: `Mục ${i + 1} (index=${i}): ${s.heading}`, label: `Mục ${i + 1}: ${s.heading}` })),
          { value: "Câu hỏi thường gặp (FAQ)", label: "Câu hỏi thường gặp" },
        ],
      }}
      ask={async (message, history, signal, images) => {
        if (!(await before())) throw new Error("Chưa lưu được bài viết, hãy thử lại");
        const asked = current.current;
        const got = await callBe(DraftChatResponseSchema, `writing/articles/${articleId}/draft/chat`, {
          ...jsonBody("POST", { message, history, target: target || null, aiModel: readStoredAiModel(), images }),
          signal,
        });
        const { proposal, report } = got;
        return {
          reply: got.reply,
          proposal: proposal ? {
            changes: diffDraftGroups(asked, proposal),
            apply: () => {
              if (asked !== current.current && !window.confirm("Bạn đã sửa bài sau khi hỏi AI. Áp dụng đề xuất sẽ ghi đè các sửa đó. Tiếp tục?")) return false;
              accept(proposal, report ?? null);
              return true;
            },
          } : undefined,
        };
      }}
    />
  );
}
