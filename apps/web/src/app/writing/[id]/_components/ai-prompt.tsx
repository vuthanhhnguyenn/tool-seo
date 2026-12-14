"use client"; // tells the AI what to change in the outline; the answer is a proposal to accept or drop

import { OutlineProposalSchema, type OutlineDoc, type OutlineProposal } from "@seo/shared";
import { useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { button, field, primary, Problem, TaskLoading } from "../../../_components/ui";
import { outlineText, sectionText, updateSection } from "../_utils/outline-ops";
import { DiffView } from "./diff-view";

const QUICK = ["Thêm một mục so sánh các loại", "Gộp lại còn 5 mục H2", "Thêm câu hỏi khách hay hỏi"];

type Props = {
  articleId: number;
  doc: OutlineDoc;
  target: number | null;
  /** Absent: the box sits inside one section, so there is no scope to choose. */
  setTarget?: (target: number | null) => void;
  before: () => Promise<boolean>;
  accept: (proposal: OutlineDoc) => void;
};

export function AiPrompt({ articleId, doc, target, setTarget, before, accept }: Props) {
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
    // One section asked: only that one is replaced, so later edits elsewhere are kept.
    const at = answer.target;
    const changed = at === null ? answer.asked !== doc : answer.asked.outline.sections[at] !== doc.outline.sections[at];
    if (changed && !window.confirm("Bạn đã sửa dàn ý sau khi hỏi AI. Nhận đề xuất sẽ mất các sửa đó. Tiếp tục?")) return;
    accept(at === null ? answer.proposal : updateSection(doc, at, answer.proposal.outline.sections[at]));
    setAnswer(null);
    setText("");
  }

  return (
    <section className={setTarget ? "card flex flex-col gap-3" : "flex flex-col gap-3 rounded-lg border border-line p-3"}>
      <h2 className="font-semibold">{setTarget ? "Nhờ AI sửa dàn ý" : "AI viết lại mục này"}</h2>
      {setTarget && <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Phạm vi</span>
        <select className={field} value={target ?? ""} onChange={(e) => setTarget(e.target.value === "" ? null : Number(e.target.value))}>
          <option value="">Cả dàn ý</option>
          {doc.outline.sections.map((s, i) => (
            <option key={i} value={i}>
              Mục {i + 1}: {s.heading}
            </option>
          ))}
        </select>
      </label>}
      <textarea rows={3} maxLength={1000} aria-label="Yêu cầu cho AI" className={field} placeholder="Ví dụ: mục 2 nói kỹ hơn về cách chọn số lớp" value={text} onChange={(e) => setText(e.target.value)} />
      {setTarget && <div className="flex flex-wrap gap-2">
        {QUICK.map((q) => (
          <button key={q} type="button" className="chip cursor-pointer" onClick={() => setText(q)}>
            {q}
          </button>
        ))}
      </div>}
      <button type="button" className={`${primary} self-start`} disabled={busy || !text.trim()} onClick={send}>
        {busy && <span className="spinner" aria-hidden="true" />}
        {busy ? "AI đang sửa…" : "Gửi yêu cầu"}
      </button>
      {busy && <TaskLoading label="AI đang chỉnh sửa dàn ý…" detail="Dàn ý hiện tại được giữ nguyên cho đến khi bạn nhận đề xuất." />}
      {error && <Problem message={error} />}
      {answer && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">Đề xuất của AI (chưa lưu)</p>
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
