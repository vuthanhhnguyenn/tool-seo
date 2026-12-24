"use client"; // Conversational AI drawer for Q&A and editing the full outline (titles, H1, meta, slug, sections, FAQ)

import { OutlineChatResponseSchema, OutlineProposalSchema, type OutlineDoc, type OutlineProposal } from "@seo/shared";
import { useEffect, useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { button, field, primary, Problem } from "../../../_components/ui";
import { readStoredAiModel } from "../../_components/model-picker";
import { outlineText, sectionText, updateSection } from "../_utils/outline-ops";
import { ChatPanel, type ChangeGroup } from "./chat-panel";
import { DiffView } from "./diff-view";

const QUICK = [
  "Đánh giá dàn ý này đã ổn chưa?",
  "Viết lại Title SEO, H1 và Meta hấp dẫn hơn",
  "Gộp gọn lại còn 5 mục H2",
  "Thêm câu hỏi FAQ sát nhu cầu khách",
];

function diffOutlineGroups(before: OutlineDoc, after: OutlineDoc): ChangeGroup[] {
  const b = before.outline;
  const a = after.outline;
  const groups: ChangeGroup[] = [];

  const metaItems: ChangeGroup["items"] = [];
  a.titles.forEach((t, i) => {
    const prev = b.titles[i] ?? "";
    if (t.trim() !== prev.trim()) metaItems.push({ field: `Title SEO ${i + 1}`, before: prev, after: t });
  });
  if ((a.h1 ?? "").trim() !== (b.h1 ?? "").trim()) {
    metaItems.push({ field: "Tiêu đề H1", before: b.h1 ?? "", after: a.h1 ?? "" });
  }
  if (a.meta.trim() !== b.meta.trim()) {
    metaItems.push({ field: "Meta description", before: b.meta, after: a.meta });
  }
  if (a.slug.trim() !== b.slug.trim()) {
    metaItems.push({ field: "Slug", before: b.slug, after: a.slug });
  }
  if (metaItems.length > 0) {
    groups.push({ key: "meta", title: "Title SEO, H1, Meta & Slug", items: metaItems });
  }

  const maxSec = Math.max(b.sections.length, a.sections.length);
  for (let i = 0; i < maxSec; i++) {
    const bs = b.sections[i];
    const as = a.sections[i];
    if (!bs && as) {
      groups.push({
        key: `sec-${i}`,
        title: `Thêm Mục ${i + 1}: ${as.heading}`,
        items: [{ field: "Nội dung mới", before: "", after: `H${as.level}: ${as.heading}${as.angle ? ` — ${as.angle}` : ""}` }],
      });
      continue;
    }
    if (bs && !as) {
      groups.push({
        key: `sec-${i}`,
        title: `Xóa Mục ${i + 1}: ${bs.heading}`,
        items: [{ field: "Mục bị xóa", before: `H${bs.level}: ${bs.heading}`, after: "(Đã xóa)" }],
      });
      continue;
    }
    if (!bs || !as) continue;

    const secItems: ChangeGroup["items"] = [];
    const bHead = `H${bs.level}: ${bs.heading}${bs.angle ? ` — ${bs.angle}` : ""}`;
    const aHead = `H${as.level}: ${as.heading}${as.angle ? ` — ${as.angle}` : ""}`;
    if (bHead !== aHead) {
      secItems.push({ field: "Tiêu đề / Góc nhìn", before: bHead, after: aHead });
    }
    if (bs.mustCover.join(" | ") !== as.mustCover.join(" | ")) {
      secItems.push({
        field: "Ý phải nói",
        before: bs.mustCover.map((x) => `• ${x}`).join("\n") || "(Trống)",
        after: as.mustCover.map((x) => `• ${x}`).join("\n") || "(Trống)",
      });
    }
    const bTerms = [...bs.secondary, ...bs.terms].join(", ");
    const aTerms = [...as.secondary, ...as.terms].join(", ");
    if (bTerms !== aTerms) {
      secItems.push({ field: "Từ khóa / Cụm nên có", before: bTerms || "(Trống)", after: aTerms || "(Trống)" });
    }
    if (bs.targetWords !== as.targetWords) {
      secItems.push({ field: "Độ dài", before: `${bs.targetWords} từ`, after: `${as.targetWords} từ` });
    }
    if (secItems.length > 0) {
      groups.push({ key: `sec-${i}`, title: `Mục ${i + 1}: ${as.heading}`, items: secItems });
    }
  }

  if (b.faq.join("\n") !== a.faq.join("\n")) {
    groups.push({
      key: "faq",
      title: "Câu hỏi thường gặp (FAQ)",
      items: [
        {
          field: "Danh sách câu hỏi",
          before: b.faq.length ? b.faq.map((q) => `• ${q}`).join("\n") : "(Trống)",
          after: a.faq.length ? a.faq.map((q) => `• ${q}`).join("\n") : "(Trống)",
        },
      ],
    });
  }

  return groups;
}

type Props = {
  articleId: number;
  doc: OutlineDoc;
  target: number | null;
  /** Absent: the box sits inside one section, so it stays a compact single-section rewriter. */
  setTarget?: (target: number | null) => void;
  before: () => Promise<boolean>;
  accept: (proposal: OutlineDoc) => void;
};

export function AiPrompt({ articleId, doc, target, setTarget, before, accept }: Props) {
  if (!setTarget) {
    return <SectionAiPrompt articleId={articleId} doc={doc} target={target} before={before} accept={accept} />;
  }
  return (
    <OutlineChatPanel
      articleId={articleId}
      doc={doc}
      target={target}
      setTarget={setTarget}
      before={before}
      accept={accept}
    />
  );
}

function OutlineChatPanel({ articleId, doc, target, setTarget, before, accept }: Props & { setTarget: (target: number | null) => void }) {
  const current = useRef(doc);
  useEffect(() => { current.current = doc; }, [doc]);

  return (
    <ChatPanel
      storeKey={`outline-${articleId}`}
      subject="dàn ý"
      quick={QUICK}
      placeholder="Hỏi hoặc nhờ sửa dàn ý"
      scope={{
        value: target === null ? "" : String(target),
        onChange: (value) => setTarget(value === "" ? null : Number(value)),
        options: [
          { value: "", label: "Toàn bộ dàn ý" },
          ...doc.outline.sections.map((s, i) => ({ value: String(i), label: `Mục ${i + 1}: ${s.heading}` })),
        ],
      }}
      ask={async (message, history, signal, images) => {
        if (!(await before())) throw new Error("Chưa lưu được dàn ý, hãy thử lại");
        const asked = current.current;
        const { reply, proposal } = await callBe(OutlineChatResponseSchema, `writing/articles/${articleId}/outline/chat`, {
          ...jsonBody("POST", { message, history, sectionIndex: target, aiModel: readStoredAiModel(), images }),
          signal,
        });
        return {
          reply,
          proposal: proposal ? {
            changes: diffOutlineGroups(asked, proposal),
            apply: () => {
              if (asked !== current.current && !window.confirm("Bạn đã sửa dàn ý sau khi hỏi AI. Áp dụng đề xuất sẽ ghi đè các sửa đó. Tiếp tục?")) return false;
              accept(proposal);
              return true;
            },
          } : undefined,
        };
      }}
    />
  );
}

function SectionAiPrompt({ articleId, doc, target, before, accept }: Omit<Props, "setTarget">) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<(OutlineProposal & { asked: OutlineDoc; target: number | null }) | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    setAnswer(null);
    try {
      if (!(await before())) throw new Error("Chưa lưu được dàn ý, hãy thử lại");
      const got = await callBe(OutlineProposalSchema, `writing/articles/${articleId}/outline/ai-edit`, jsonBody("POST", { instruction: text, sectionIndex: target }));
      setAnswer({ ...got, asked: doc, target });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function take() {
    if (!answer) return;
    const at = answer.target;
    const changed = at === null ? answer.asked !== doc : answer.asked.outline.sections[at] !== doc.outline.sections[at];
    if (changed && !window.confirm("Bạn đã sửa dàn ý sau khi hỏi AI. Nhận đề xuất sẽ mất các sửa đó. Tiếp tục?")) return;
    accept(at === null ? answer.proposal : updateSection(doc, at, answer.proposal.outline.sections[at]));
    setAnswer(null);
    setText("");
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-line p-3">
      <h2 className="text-sm font-semibold">AI viết lại mục này</h2>
      <textarea
        rows={2}
        maxLength={1000}
        aria-label="Yêu cầu viết lại mục"
        className={field}
        placeholder="Ví dụ: viết kỹ hơn về cách chọn số lớp carton"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="button" className={`${primary} self-start`} disabled={busy || !text.trim()} onClick={() => void send()}>
        {busy && <span className="spinner" aria-hidden="true" />}
        {busy ? "AI đang sửa…" : "Gửi yêu cầu"}
      </button>
      {error && <Problem message={error} />}
      {answer && (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium">Đề xuất của AI (chưa lưu)</p>
          <DiffView
            before={answer.target === null ? outlineText(answer.asked) : sectionText(answer.asked.outline.sections[answer.target])}
            after={answer.target === null ? outlineText(answer.proposal) : sectionText(answer.proposal.outline.sections[answer.target])}
          />
          <div className="flex gap-2">
            <button type="button" className={primary} onClick={take}>
              Nhận
            </button>
            <button type="button" className={button} onClick={() => setAnswer(null)}>
              Bỏ
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
