"use client"; // asks the AI for three replacements and lets the user pick one

import { IdeasSchema, type IdeaField, type IdeaOption } from "@seo/shared";
import { useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { button, Problem, TaskLoading } from "../../../_components/ui";
import { Counter, LIMITS } from "./counter";

const LABEL: Record<IdeaField, string> = { title: "AI đổi tiêu đề", meta: "AI đổi meta", sapo: "AI đổi sapo" };

type Props = { articleId: number; field: IdeaField; use: (option: IdeaOption) => void; before?: () => Promise<boolean> };

export function Ideas({ articleId, field, use, before }: Props) {
  const [options, setOptions] = useState<IdeaOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function ask() {
    setBusy(true);
    setError(null);
    try {
      if (before && !(await before())) throw new Error("Chưa lưu được thay đổi, hãy thử lại");
      const got = await callBe(IdeasSchema, `writing/articles/${articleId}/ideas`, jsonBody("POST", { field }));
      setOptions(got.options);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={busy} onClick={ask}>
          {busy && <span className="spinner" aria-hidden="true" />}
          {busy ? "AI đang nghĩ…" : LABEL[field]}
        </button>
        {options.length > 0 && (
          <button type="button" className="link" onClick={() => setOptions([])}>
            Ẩn phương án
          </button>
        )}
      </div>
      {busy && <TaskLoading label="AI đang tạo phương án…" detail="Chọn một phương án để thay vào nội dung." />}
      {error && <Problem message={error} />}
      {options.length > 0 && (
        <ul className="flex flex-col gap-2">
          {options.map((option, i) => (
            <li key={i} className="flex items-start gap-3 rounded-lg border border-line bg-raised p-2 text-sm">
              <span className="flex-1 whitespace-pre-wrap">{option.text}</span>
              {field !== "sapo" && <Counter text={option.text} range={LIMITS[field]} />}
              <button
                type="button"
                className={button}
                onClick={() => {
                  use(option);
                  setOptions([]);
                }}
              >
                Dùng
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
