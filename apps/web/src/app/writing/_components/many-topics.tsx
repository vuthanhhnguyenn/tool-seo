"use client"; // a form that starts one article for each keyword

import { ArticleManyResultSchema, isWholeCatalog, ProductGroupSchema, WritingStyleSchema, type ArticleManyResult, type WritingStyle } from "@seo/shared";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { confirmProduct } from "@/lib/confirm-product";
import { openMyClaude } from "@/lib/my-claude";
import { jsonBody, useList } from "@/lib/use-load";
import { button, Card, field, primary, Problem } from "../../_components/ui";
import { MAX_TOPICS, readTopics, topicForm } from "../_utils/many-topics";
import { ModelPicker } from "./model-picker";
import { StyleFields } from "./style-fields";

const Groups = ProductGroupSchema.array();

type Started = ArticleManyResult & { skipped: string[] };

export function ManyTopics() {
  const groups = useList(Groups, "catalog/groups");
  const [text, setText] = useState("");
  const [notes, setNotes] = useState("");
  const [style, setStyle] = useState<WritingStyle>(() => WritingStyleSchema.parse({}));
  const [groupId, setGroupId] = useState<number | null>(null);
  const [doing, setDoing] = useState("");
  const [error, setError] = useState("");
  const [started, setStarted] = useState<Started | null>(null);
  const lock = useRef(false);

  const topics = readTopics(text);
  const tooMany = topics.length > MAX_TOPICS;
  const wholeCatalog = groups.data?.find((group) => isWholeCatalog(group.name)) ?? groups.data?.[0];
  const group = groupId ?? wholeCatalog?.id;

  async function start(event: FormEvent) {
    event.preventDefault();
    if (lock.current || group === undefined) return;
    lock.current = true;
    setError("");
    try {
      if (!(await openMyClaude("writing"))) return;
      const ready: string[] = [];
      const skipped: string[] = [];
      for (const [index, keyword] of topics.entries()) {
        setDoing(`Đang kiểm tra sản phẩm ${index + 1}/${topics.length}: ${keyword}`);
        ((await confirmProduct(keyword, [])) ? ready : skipped).push(keyword);
      }
      if (ready.length === 0) return setError("Chưa có từ khóa nào được xác nhận sản phẩm nên chưa viết bài nào.");
      setDoing("Đang tạo bài");
      const made = await callBe(ArticleManyResultSchema, "writing/articles/many", jsonBody("POST", {
        articles: ready.map((keyword) => topicForm(keyword, { groupId: group, notes, style })),
      }));
      setStarted({ ...made, skipped });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      lock.current = false;
      setDoing("");
    }
  }

  if (started) {
    return (
      <Card title={`Đang viết ${started.articles.length} bài`}>
        <p className="text-sm text-muted">AI viết lần lượt, mỗi bài vài phút. Bạn có thể đóng trang này, bài xong nằm trong danh sách Bài viết để duyệt.</p>
        <ol className="divide-y divide-line">
          {started.articles.map(({ id, keyword }) => (
            <li key={id} className="py-2"><Link href={`/writing/${id}`} className="link font-medium">{keyword}</Link></li>
          ))}
        </ol>
        {started.skipped.length > 0 && (
          <p className="text-sm text-warn">Chưa viết vì sản phẩm chưa được xác nhận: {started.skipped.join(", ")}.</p>
        )}
        <div className="flex flex-wrap gap-2">
          <Link href="/writing" className={primary}>Xem danh sách bài</Link>
          <button type="button" className={button} onClick={() => { setStarted(null); setText(""); }}>Viết thêm từ khóa khác</button>
        </div>
      </Card>
    );
  }

  return (
    <Card title="Từ khóa cần viết">
      <form className="flex flex-col gap-4" onSubmit={start}>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">Mỗi dòng một từ khóa, tối đa {MAX_TOPICS}</span>
          <textarea
            className={`${field} min-h-36 resize-y`}
            value={text}
            disabled={Boolean(doing)}
            onChange={(event) => setText(event.target.value)}
            placeholder={"thùng carton 5 lớp\nmàng pe quấn pallet"}
          />
          <span role="status" className={tooMany ? "text-danger" : "text-muted"}>
            {tooMany ? `Đang có ${topics.length} từ khóa, hãy bớt còn ${MAX_TOPICS}.` : `${topics.length} từ khóa. AI hỏi lại bạn khi chưa rõ một sản phẩm.`}
          </span>
        </label>
        <details className="text-sm">
          <summary className="link w-fit cursor-pointer">Tùy chọn cho mọi bài</summary>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="font-medium">Nhóm sản phẩm</span>
              <select className={field} value={group ?? ""} onChange={(event) => setGroupId(Number(event.target.value))}>
                {groups.data?.map((item) => <option key={item.id} value={item.id}>{isWholeCatalog(item.name) ? "Toàn bộ catalog" : item.name}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-medium">Yêu cầu thêm</span>
              <textarea rows={2} maxLength={2000} className={field} value={notes} onChange={(event) => setNotes(event.target.value)} />
            </label>
            <p className="text-muted md:col-span-2">Khung bài tự chọn theo từng từ khóa.</p>
            <StyleFields value={style} onChange={setStyle} />
          </div>
        </details>
        {groups.error && <Problem message={groups.error} retry={groups.reload} />}
        {error && <Problem message={error} />}
        <div className="flex flex-wrap items-center gap-2">
          <ModelPicker compact disabled={Boolean(doing)} />
          <button type="submit" className={primary} disabled={Boolean(doing) || topics.length === 0 || tooMany || group === undefined}>
            {doing && <span className="spinner" aria-hidden="true" />}
            {topics.length > 1 ? `Viết ${topics.length} bài` : "Viết bài"}
          </button>
          {doing && <span role="status" className="text-sm text-muted">{doing}</span>}
        </div>
      </form>
    </Card>
  );
}
