"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { errorMessage } from "@/lib/be-client";
import { answersText, onProductUnclear, saveProductNote, type Understanding } from "@/lib/confirm-product";
import { button, field, primary, Spinner } from "./ui";
import { SellsChoice } from "./sells-choice";

type Asking = { understanding: Understanding; answer: (confirmed: boolean) => void };

/** Asks someone at Hupuna about a product the AI is not sure of, before an article is written. */
export function ProductQuestions() {
  const [asking, setAsking] = useState<Asking | null>(null);

  useEffect(
    () =>
      onProductUnclear(
        (understanding) =>
          new Promise((resolve) => {
            setAsking({
              understanding,
              answer: (confirmed) => {
                setAsking(null);
                resolve(confirmed);
              },
            });
          }),
      ),
    [],
  );

  return asking && createPortal(<Dialog {...asking} />, document.body);
}

function Dialog({ understanding, answer }: Asking) {
  const { questions, aiFailed } = understanding;
  const [name, setName] = useState(understanding.name);
  const [meaning, setMeaning] = useState(understanding.meaning);
  const [sells, setSells] = useState(understanding.sells);
  const [answers, setAnswers] = useState(() => questions.map(() => ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const details = answersText(questions.map(({ question }, index) => ({ question, answer: answers[index] })));
      await saveProductNote({ name, meaning, sells, details });
      answer(true);
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Xác nhận sản phẩm trước khi viết"
      className="fixed inset-0 z-[70] grid place-items-center bg-black/40 p-4"
      onKeyDown={(event) => event.key === "Escape" && !busy && answer(false)}
    >
      <form onSubmit={confirm} className="card flex max-h-full w-full max-w-xl flex-col gap-4 overflow-y-auto shadow-lg">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg">AI cần bạn xác nhận sản phẩm</h2>
          <p className="text-sm text-muted">
            {aiFailed
              ? "AI chưa đọc được dữ liệu, và sản phẩm này không có trong danh mục. Bạn mô tả giúp để bài không viết sai."
              : "AI chưa chắc đã hiểu đúng. Bạn sửa chỗ sai giúp, các bài sau sẽ dùng lại câu trả lời này."}
          </p>
        </div>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Tên sản phẩm
          <input autoFocus className={field} value={name} maxLength={120} required onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Sản phẩm này là gì
          <textarea
            className={field}
            rows={4}
            value={meaning}
            maxLength={2000}
            required
            placeholder="Làm từ gì, trông ra sao, dùng để làm gì"
            onChange={(event) => setMeaning(event.target.value)}
          />
        </label>
        {questions.map(({ question, why, options }, index) => {
          const set = (value: string) => setAnswers((all) => all.map((old, at) => (at === index ? value : old)));
          return (
            <fieldset key={question} className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">{question}</legend>
              {why && <p className="text-sm text-muted">{why}</p>}
              {options.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {options.map((option) => (
                    <button
                      key={option}
                      type="button"
                      className={answers[index] === option ? primary : button}
                      aria-pressed={answers[index] === option}
                      onClick={() => set(answers[index] === option ? "" : option)}
                    >
                      {option}
                    </button>
                  ))}
                </div>
              )}
              <input
                className={field}
                aria-label={`Câu trả lời: ${question}`}
                placeholder="Hoặc nhập câu trả lời, bỏ trống nếu chưa rõ"
                maxLength={600}
                value={answers[index]}
                onChange={(event) => set(event.target.value)}
              />
            </fieldset>
          );
        })}
        <SellsChoice value={sells} onChange={setSells} />
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={button} disabled={busy} onClick={() => answer(false)}>Để sau</button>
          <button type="submit" className={primary} disabled={busy}>
            {busy ? <><Spinner /> Đang lưu…</> : "Xác nhận và viết"}
          </button>
        </div>
      </form>
    </div>
  );
}
