"use client"; // new run form and run list

import { CreateRunSchema, ProductGroupSchema, RunSchema, RunStartedSchema } from "@seo/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody, useLoad } from "@/lib/use-load";
import { Card, field, Problem, primary } from "../../_components/ui";
import { RUN_STATUS } from "./labels";

const Groups = ProductGroupSchema.array();
const RunList = RunSchema.array();
const CARTON = 36;

export function Runs() {
  const runs = useLoad(RunList, "research/runs");
  const groups = useLoad(Groups, "catalog/groups");
  const router = useRouter();
  const [seeds, setSeeds] = useState("");
  const [groupId, setGroupId] = useState(CARTON);
  const [auto, setAuto] = useState(false);
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});

  async function start(event: React.FormEvent) {
    event.preventDefault();
    const parsed = CreateRunSchema.safeParse({
      seeds: seeds.split("\n").filter((s) => s.trim()),
      groupId,
      auto,
    });
    if (!parsed.success) return setState({ error: "Nhập từ 1 đến 5 từ khóa gốc, mỗi dòng một từ" });
    setState({ busy: true });
    try {
      const { runId } = await callBe(RunStartedSchema, "research/runs", jsonBody("POST", parsed.data));
      router.push(`/research/${runId}`);
    } catch (cause) {
      setState({ error: errorMessage(cause) });
    }
  }

  return (
    <>
      <Card title="Lượt mới">
        {groups.error && <Problem message={groups.error} retry={groups.reload} />}
        {groups.data?.length === 0 && (
          <p className="text-sm">
            Chưa có sản phẩm. Hãy{" "}
            <Link href="/data" className="underline">
              đồng bộ website
            </Link>{" "}
            trước.
          </p>
        )}
        <form onSubmit={start} className="flex flex-col gap-3 text-sm">
          <label className="flex flex-col gap-1">
            Từ khóa gốc (1 đến 5, mỗi dòng một từ)
            <textarea className={field} rows={3} value={seeds} onChange={(e) => setSeeds(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1">
            Nhóm sản phẩm
            <select className={field} value={groupId} onChange={(e) => setGroupId(Number(e.target.value))}>
              {groups.data?.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.count})
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            Chạy một mạch (AI tự quyết cả từ chưa chắc; vẫn hỏi trước khi tốn lượt tra)
          </label>
          <button type="submit" className={`${primary} self-start`} disabled={state.busy || !groups.data?.length}>
            Bắt đầu
          </button>
          {state.error && <Problem message={state.error} />}
        </form>
      </Card>
      <Card title="Các lượt đã chạy">
        {runs.error && <Problem message={runs.error} retry={runs.reload} />}
        {!runs.data && !runs.error && <p>Đang tải...</p>}
        {runs.data?.length === 0 && <p className="text-sm">Chưa có lượt nào.</p>}
        <ul className="flex flex-col gap-1 text-sm">
          {runs.data?.map((r) => (
            <li key={r.id}>
              <Link href={`/research/${r.id}`} className="underline">
                #{r.id} {r.seeds.join(", ")}
              </Link>{" "}
              · {RUN_STATUS[r.status]}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
