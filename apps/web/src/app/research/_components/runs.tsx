"use client"; // new run form and run list

import { isWholeCatalog, ProductGroupSchema, RunSchema, RunStartedSchema, type RunStatus } from "@seo/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody, useLoad } from "@/lib/use-load";
import { Card, field, Problem, primary } from "../../_components/ui";
import { readCreateRun } from "../_utils/create-run";
import { RUN_STATUS } from "./labels";

const Groups = ProductGroupSchema.array();
const groupLabel = (name?: string) => (name && isWholeCatalog(name) ? "Toàn bộ catalog" : name);
const RunList = RunSchema.array();
const TONE: Partial<Record<RunStatus, string>> = { done: "badge-accent", failed: "badge-danger", awaiting_budget: "badge-orange" };

export function Runs() {
  const runs = useLoad(RunList, "research/runs");
  const groups = useLoad(Groups, "catalog/groups");
  const router = useRouter();
  const [seeds, setSeeds] = useState("");
  const [groupId, setGroupId] = useState<number | null>(null);
  const currentGroup = groupId ?? groups.data?.find((g) => isWholeCatalog(g.name))?.id ?? groups.data?.[0]?.id ?? null;
  const [auto, setAuto] = useState(false);
  const [newProduct, setNewProduct] = useState(false);
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});

  async function start(event: React.FormEvent) {
    event.preventDefault();
    if (currentGroup === null) {
      setState({ error: "Chưa có nhóm sản phẩm. Hãy đồng bộ website ở màn Dữ liệu trước." });
      return;
    }
    const parsed = readCreateRun({ seeds, groupId: currentGroup, auto, newProduct });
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
            Từ khóa gốc (tối đa 5, mỗi dòng một từ · gợi ý tìm kiếm miễn phí)
            <textarea className={field} rows={3} placeholder={"hộp carton\nthùng carton chuyển nhà"} value={seeds} onChange={(e) => setSeeds(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1">
            Nhóm sản phẩm
            <select className={field} value={currentGroup ?? ""} onChange={(e) => setGroupId(Number(e.target.value))}>
              {!groups.data && <option value="">Đang tải nhóm…</option>}
              {groups.data?.map((g) => (
                <option key={g.id} value={g.id}>
                  {isWholeCatalog(g.name) ? "Toàn bộ catalog" : `${g.name} (${g.count})`}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            AI tự quyết cả từ chưa chắc
          </label>
          <label className="flex flex-col gap-1">
            <span className="flex items-center gap-2">
              <input type="checkbox" checked={newProduct} onChange={(e) => setNewProduct(e.target.checked)} />
              Phát triển sản phẩm mới
            </span>
            <span className="text-muted">Giữ cả từ về sản phẩm công ty chưa bán, để xem có nên làm hàng mới. Không tự thêm thông số.</span>
          </label>
          <button type="submit" className={`${primary} self-start`} disabled={state.busy || !groups.data?.length}>
            {state.busy && <span className="spinner" aria-hidden="true" />}
            {state.busy ? "Đang bắt đầu..." : "Bắt đầu"}
          </button>
          {state.error && <Problem message={state.error} />}
        </form>
      </Card>
      <Card title="Các lượt đã chạy">
        {runs.error && <Problem message={runs.error} retry={runs.reload} />}
        {!runs.data && !runs.error && (
          <div role="status" aria-label="Đang tải" className="flex flex-col gap-2">
            <div className="skeleton h-4 w-48" />
            <div className="skeleton h-4 w-72" />
            <div className="skeleton h-4 w-60" />
          </div>
        )}
        {runs.data?.length === 0 && <p className="text-sm">Chưa có lượt nào.</p>}
        {runs.data && runs.data.length > 0 && (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Từ khóa gốc</th>
                  <th>Nhóm sản phẩm</th>
                  <th>Ngày tạo</th>
                  <th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {runs.data.map((r) => (
                  <tr key={r.id} className="row-link" onClick={() => router.push(`/research/${r.id}`)}>
                    <td>
                      <Link href={`/research/${r.id}`} className="font-medium" onClick={(e) => e.stopPropagation()}>
                        #{r.id} {r.seeds.join(", ")}
                      </Link>
                    </td>
                    <td>{groupLabel(groups.data?.find((g) => g.id === r.groupId)?.name)}</td>
                    <td className="text-muted">{new Date(r.createdAt).toLocaleDateString("vi-VN")}</td>
                    <td>
                      <span className={`badge ${TONE[r.status] ?? "badge-blue"}`}>{RUN_STATUS[r.status]}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
