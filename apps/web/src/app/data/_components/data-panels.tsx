"use client"; // sync button, company form and product list

import {
  CompanyInfoSchema,
  CreateJobResponseSchema,
  JobStatusSchema,
  ProductGroupSchema,
  ProductSchema,
  SyncResultSchema,
  type CompanyInfo,
} from "@seo/shared";
import { useEffect, useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody, useLoad } from "@/lib/use-load";
import { Card, field, Problem, primary } from "../../_components/ui";

const Groups = ProductGroupSchema.array();
const Products = ProductSchema.array();
const WAIT_MS = 2000;

export function DataPanels() {
  const groups = useLoad(Groups, "catalog/groups");
  const [groupId, setGroupId] = useState<number | null>(null);
  return (
    <>
      <SyncPanel done={groups.reload} />
      <CompanyForm />
      <Card title="Sản phẩm">
        {groups.error && <Problem message={groups.error} retry={groups.reload} />}
        {!groups.data && !groups.error && (
          <div role="status" aria-label="Đang tải" className="flex flex-col gap-2">
            <div className="skeleton h-4 w-48" />
            <div className="skeleton h-4 w-72" />
            <div className="skeleton h-4 w-60" />
          </div>
        )}
        {groups.data?.length === 0 && <p>Chưa có dữ liệu. Bấm Đồng bộ website.</p>}
        {groups.data && groups.data.length > 0 && (
          <select
            aria-label="Nhóm sản phẩm"
            className={field}
            value={groupId ?? ""}
            onChange={(e) => setGroupId(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">Chọn nhóm sản phẩm</option>
            {groups.data.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.count})
              </option>
            ))}
          </select>
        )}
        {groupId !== null && <ProductList groupId={groupId} />}
      </Card>
    </>
  );
}

function SyncPanel({ done }: { done: () => void }) {
  const [state, setState] = useState<{ busy?: boolean; message?: string; error?: string }>({});
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true; // StrictMode mounts twice; the cleanup below must not stick
    return () => {
      alive.current = false;
    };
  }, []);

  async function sync() {
    setState({ busy: true, message: "Đang đồng bộ..." });
    try {
      const { jobId } = await callBe(CreateJobResponseSchema, "catalog/sync", { method: "POST" });
      for (let i = 0; i < 150; i++) {
        await new Promise((r) => setTimeout(r, WAIT_MS));
        if (!alive.current) return;
        const job = await callBe(JobStatusSchema, `jobs/${jobId}`);
        if (!alive.current) return;
        if (job.state === "failed") throw new Error(job.error ?? "Đồng bộ lỗi");
        if (job.state === "completed") {
          const r = SyncResultSchema.parse(job.result);
          setState({ message: `Xong: ${r.products} sản phẩm, ${r.groups} nhóm, ${r.posts} bài và trang` });
          done();
          return;
        }
        setState({ busy: true, message: `Đang đồng bộ ${job.progress}%` });
      }
      throw new Error("Đồng bộ chạy quá 5 phút, hãy kiểm tra lại job ở backend rồi thử lại.");
    } catch (cause) {
      setState({ error: errorMessage(cause) });
    }
  }

  return (
    <Card title="Website công ty">
      <p className="text-sm">Đồng bộ lại khi website đổi. Không tốn điểm.</p>
      <button type="button" className={`${primary} self-start`} onClick={sync} disabled={state.busy}>
        {state.busy && <span className="spinner" aria-hidden="true" />}
        {state.busy ? "Đang đồng bộ..." : "Đồng bộ website"}
      </button>
      {state.message && <p className="text-sm">{state.message}</p>}
      {state.error && <Problem message={state.error} />}
    </Card>
  );
}

function CompanyForm() {
  const { data, error, reload } = useLoad(CompanyInfoSchema, "settings/company");
  return (
    <Card title="Thông tin công ty">
      {error && <Problem message={error} retry={reload} />}
      {!data && !error && (
        <div role="status" aria-label="Đang tải" className="flex flex-col gap-2">
          <div className="skeleton h-4 w-48" />
          <div className="skeleton h-4 w-72" />
          <div className="skeleton h-4 w-60" />
        </div>
      )}
      {data && <CompanyFields initial={data} />}
    </Card>
  );
}

function CompanyFields({ initial }: { initial: CompanyInfo }) {
  const [brand, setBrand] = useState(initial.brand);
  const [contact, setContact] = useState(initial.contact);
  const [areas, setAreas] = useState(initial.deliveryAreas.join("\n"));
  const [rivals, setRivals] = useState(initial.competitors.join("\n"));
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await callBe(
        CompanyInfoSchema,
        "settings/company",
        jsonBody("PUT", { brand, contact, deliveryAreas: areas.split("\n"), competitors: rivals.split("\n") }),
      );
      setMessage({ text: "Đã lưu", ok: true });
    } catch (cause) {
      setMessage({ text: errorMessage(cause), ok: false });
    } finally {
      setBusy(false);
    }
  }

  const label = "flex flex-col gap-1 text-sm";
  return (
    <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
      <label className={label}>
        Thương hiệu
        <input className={field} value={brand} onChange={(e) => setBrand(e.target.value)} required />
      </label>
      <label className={label}>
        Hotline hoặc Zalo
        <input className={field} value={contact} onChange={(e) => setContact(e.target.value)} />
      </label>
      <label className={label}>
        Khu vực giao hàng (mỗi dòng một nơi)
        <textarea className={field} rows={4} value={areas} onChange={(e) => setAreas(e.target.value)} />
      </label>
      <label className={label}>
        Đối thủ cần loại (tùy chọn)
        <textarea className={field} rows={4} value={rivals} onChange={(e) => setRivals(e.target.value)} />
      </label>
      <button type="submit" className={`${primary} justify-self-start`} disabled={busy}>
        {busy && <span className="spinner" aria-hidden="true" />}
        {busy ? "Đang lưu..." : "Lưu"}
      </button>
      {message && (
        <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "" : "text-danger"}`}>
          {message.text}
        </p>
      )}
    </form>
  );
}

function ProductList({ groupId }: { groupId: number }) {
  const { data, error, reload } = useLoad(Products, `catalog/products?groupId=${groupId}`);
  if (error) return <Problem message={error} retry={reload} />;
  if (!data)
    return (
      <div role="status" aria-label="Đang tải" className="flex flex-col gap-2">
        <div className="skeleton h-4 w-48" />
        <div className="skeleton h-4 w-72" />
        <div className="skeleton h-4 w-60" />
      </div>
    );
  if (data.length === 0) return <p>Nhóm này chưa có sản phẩm.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th>Sản phẩm</th>
            <th>Thuộc tính</th>
          </tr>
        </thead>
        <tbody>
          {data.map((p) => (
            <tr key={p.id}>
              <td>
                <a href={p.url} target="_blank" rel="noreferrer" className="underline">
                  {p.name}
                </a>
              </td>
              <td>
                {p.attributes.length === 0 ? (
                  <span className="badge badge-orange">Thiếu thuộc tính</span>
                ) : (
                  <span className="text-muted">{p.attributes.map((a) => `${a.name}: ${a.values.join(", ")}`).join(" · ")}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
