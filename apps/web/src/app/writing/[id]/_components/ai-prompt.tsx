"use client"; // tells the AI what to change in the outline; the answer is a proposal to accept or drop

import { OutlineProposalSchema, type OutlineDoc, type OutlineProposal } from "@seo/shared";
import { useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { button, field, primary, Problem, TaskLoading } from "../../../_components/ui";
import { outlineText } from "../_utils/outline-ops";
import { DiffView } from "./diff-view";

const QUICK = ["Thêm một mục so sánh các loại", "Gộp lại còn 5 mục H2", "Thêm câu hỏi khách hay hỏi"];

type Props = {
  articleId: number;
  doc: OutlineDoc;
  target: number | null;
  setTarget: (target: number | null) => void;
  before: () => Promise<boolean>;
  accept: (proposal: OutlineDoc) => void;
};

export function AiPrompt({ articleId, doc, target, setTarget, before, accept }: Props) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<(OutlineProposal & { asked: OutlineDoc }) | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    setAnswer(null);
    try {
      if (!(await before())) throw new Error("Chưa lưu được dàn ý, hãy thử lại");
      const got = await callBe(OutlineProposalSchema, `writing/articles/${articleId}/outline/ai-edit`, jsonBody("POST", { instruction: text, sectionIndex: target }));
      setAnswer({ ...got, asked: doc });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function take() {
    if (!answer) return;
    if (answer.asked !== doc && !window.confirm("Bạn đã sửa dàn ý sau khi hỏi AI. Nhận đề xuất sẽ mất các sửa đó. Tiếp tục?")) return;
    accept(answer.proposal);
    setAnswer(null);
    setText("");
  }

  return (
    <section id="ai-prompt" className="card flex flex-col gap-3">
      <h2 className="font-semibold">Nhờ AI sửa dàn ý</h2>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Phạm vi</span>
        <select className={field} value={target ?? ""} onChange={(e) => setTarget(e.target.value === "" ? null : Number(e.target.value))}>
          <option value="">Cả dàn ý</option>
          {doc.outline.sections.map((s, i) => (
            <option key={i} value={i}>
              Mục {i + 1}: {s.heading}
            </option>
          ))}
        </select>
      </label>
      <textarea rows={3} maxLength={1000} aria-label="Yêu cầu cho AI" className={field} placeholder="Ví dụ: mục 2 nói kỹ hơn về cách chọn số lớp" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        {QUICK.map((q) => (
          <button key={q} type="button" className="chip cursor-pointer" onClick={() => setText(q)}>
            {q}
          </button>
        ))}
      </div>
      <button type="button" className={`${primary} self-start`} disabled={busy || !text.trim()} onClick={send}>
        {busy && <span className="spinner" aria-hidden="true" />}
        {busy ? "AI đang sửa…" : "Gửi yêu cầu"}
      </button>
      {busy && <TaskLoading label="AI đang chỉnh sửa dàn ý…" detail="Dàn ý hiện tại được giữ nguyên cho đến khi bạn nhận đề xuất." />}
      {error && <Problem message={error} />}
      {answer && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">Đề xuất của AI (chưa lưu)</p>
          <DiffView before={outlineText(answer.asked)} after={outlineText(answer.proposal)} />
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
