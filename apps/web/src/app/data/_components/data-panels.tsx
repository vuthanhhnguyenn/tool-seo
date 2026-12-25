"use client";

import {
  CompanyInfoSchema,
  CreateJobResponseSchema,
  JobStatusSchema,
  ProductGroupSchema,
  ProductSchema,
  SimilarTitleSchema,
  SyncResultSchema,
  type CompanyInfo,
  type JobStatus,
  type ProductDto,
  type ProductGroupDto,
} from "@seo/shared";
import { useEffect, useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody, useList, useLoad } from "@/lib/use-load";
import { StatusBadge } from "../../_components/status";
import { button, Card, field, Pagination, Problem, primary, Spinner } from "../../_components/ui";
import { statusInfo } from "../../_utils/status.util";
import { CatalogSummarySchema, catalogContentTotal } from "../_utils/catalog-summary";
import { KnowledgePanel } from "./knowledge-panel";
import { ProductNotesPanel } from "./product-notes-panel";

const Groups = ProductGroupSchema.array();
// The catalog endpoint includes syncedAt; the shared product DTO currently strips it.
const Products = ProductSchema.extend({ syncedAt: ProductSchema.shape.url.optional() }).array();
const Posts = SimilarTitleSchema.array();
const WAIT_MS = 2000;
const EMPTY = "Chưa có dữ liệu. Bấm Đồng bộ website.";
const relativeTime = new Intl.RelativeTimeFormat("vi", { numeric: "auto" });

function Loading() {
  return (
    <div role="status" aria-label="Đang tải" className="grid gap-2">
      <Spinner label="Đang tải" />
      <div className="skeleton h-4 w-2/3" />
      <div className="skeleton h-4 w-3/4" />
      <div className="skeleton h-4 w-1/2" />
    </div>
  );
}

function CatalogState<T>({ load, children }: { load: ReturnType<typeof useLoad<T[]>>; children: (data: T[]) => React.ReactNode }) {
  if (load.error) return <Problem message={load.error} retry={load.reload} />;
  if (!load.data) return <Loading />;
  if (!load.data.length) return <p className="text-muted">{EMPTY}</p>;
  return children(load.data);
}

export function DataPanels() {
  const groups = useList(Groups, "catalog/groups");
  const products = useList(Products, "catalog/products");
  const summary = useList(CatalogSummarySchema, "catalog/summary");
  const [groupId, setGroupId] = useState<number | null>(null);
  const [postVersion, setPostVersion] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const lastSync = summary.data?.syncedAt ? Date.parse(summary.data.syncedAt) : 0;
  const minutes = lastSync ? Math.floor(Math.max(0, now - lastSync) / 60_000) : null;

  return (
    <>
      <Card title="Website công ty">
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="Nhóm sản phẩm" value={groups.data?.length} loading={!groups.data && !groups.error} />
          <Metric label="Sản phẩm" value={products.data?.length} loading={!products.data && !products.error} />
          <Metric label="Bài và trang" value={summary.data ? catalogContentTotal(summary.data) : undefined} loading={!summary.data && !summary.error} detail={summary.data ? `${summary.data.posts.toLocaleString("vi-VN")} bài · ${summary.data.pages.toLocaleString("vi-VN")} trang` : undefined} />
          <Metric label="Đồng bộ gần nhất" value={minutes === null ? undefined : minutes === 0 ? "Vừa xong" : relativeTime.format(-minutes, "minute")} loading={!summary.data && !summary.error} />
        </dl>
        {summary.error && <Problem message={summary.error} retry={summary.reload} />}
        <SyncPanel done={() => {
          setNow(Date.now());
          groups.reload();
          products.reload();
          summary.reload();
          setPostVersion((current) => current + 1);
        }} />
      </Card>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Card title="Nhóm sản phẩm">
          <CatalogState load={groups}>
            {(list) => <GroupTree groups={list} selected={groupId} select={setGroupId} />}
          </CatalogState>
        </Card>
        <Card title="Sản phẩm">
          <CatalogState load={products}>
            {(list) => <ProductTable products={list} groups={groups.data ?? []} groupId={groupId} />}
          </CatalogState>
        </Card>
      </div>

      <PostsPanel version={postVersion} empty={summary.data ? catalogContentTotal(summary.data) === 0 : false} />
      <CompanyForm />
      <ProductNotesPanel />
      <KnowledgePanel />
    </>
  );
}

function Metric({ label, value, loading, detail }: { label: string; value?: number | string; loading?: boolean; detail?: string }) {
  return (
    <div className="rounded-lg border bg-raised p-3">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-semibold text-navy">
        {loading ? <Spinner label="Đang tải" /> : typeof value === "number" ? value.toLocaleString("vi-VN") : value ?? "Chưa có dữ liệu"}
      </dd>
      {detail && <dd className="text-xs font-normal text-muted">{detail}</dd>}
    </div>
  );
}

function SyncPanel({ done }: { done: (posts: number) => void }) {
  const [state, setState] = useState<JobStatus["state"] | "idle">("idle");
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  async function sync() {
    setBusy(true);
    setError(null);
    setProgress(0);
    setState("waiting");
    try {
      const { jobId } = await callBe(CreateJobResponseSchema, "catalog/sync", { method: "POST" });
      for (let i = 0; i < 150; i++) {
        await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
        if (!alive.current) return;
        const job = await callBe(JobStatusSchema, `jobs/${jobId}`);
        if (!alive.current) return;
        if (job.state === "failed") throw new Error(job.error ?? "Đồng bộ lỗi");
        setState(job.state);
        setProgress(job.progress);
        if (job.state === "completed") {
          setProgress(100);
          done(SyncResultSchema.parse(job.result).posts);
          return;
        }
      }
      throw new Error("Đồng bộ chạy quá 5 phút. Hãy thử lại.");
    } catch (cause) {
      if (alive.current) {
        setState("failed");
        setError(errorMessage(cause));
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={primary} onClick={sync} disabled={busy}>
          {busy && <Spinner />}
          Đồng bộ website
        </button>
        <StatusBadge {...statusInfo("sync", state)} />
      </div>
      {(busy || state === "completed") && (
        <div className="flex items-center gap-2">
          <progress className="w-full" aria-label="Tiến độ đồng bộ" value={progress} max={100} />
          <span className="text-xs tabular-nums">{progress}%</span>
        </div>
      )}
      {error && <Problem message={error} retry={sync} />}
    </div>
  );
}

function GroupTree({ groups, selected, select }: { groups: ProductGroupDto[]; selected: number | null; select: (id: number | null) => void }) {
  const ids = new Set(groups.map((group) => group.id));
  function branch(items: ProductGroupDto[]): React.ReactNode {
    return (
      <ul className="grid gap-1 pl-2">
        {items.map((group) => {
          const children = groups.filter((item) => item.parentId === group.id && item.id !== group.id);
          return (
            <li key={group.id}>
              <button type="button" aria-pressed={selected === group.id} className="w-full rounded-lg p-2 text-left hover:bg-raised aria-pressed:bg-accent/8" onClick={() => select(group.id)}>
                {group.name} <span className="text-xs text-muted">({group.count})</span>
              </button>
              {children.length > 0 && branch(children)}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="max-h-96 overflow-auto">
      <button type="button" aria-pressed={selected === null} className="w-full rounded-lg p-2 text-left font-semibold hover:bg-raised aria-pressed:bg-accent/8" onClick={() => select(null)}>Tất cả nhóm</button>
      {branch(groups.filter((group) => !group.parentId || group.parentId === group.id || !ids.has(group.parentId)))}
    </div>
  );
}

function ProductTable({ products, groups, groupId }: { products: ProductDto[]; groups: ProductGroupDto[]; groupId: number | null }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [selected, setSelected] = useState<ProductDto | null>(null);
  const names = new Map(groups.map((group) => [group.id, group.name]));
  const selectedGroups = new Set<number>();
  const pending = groupId === null ? [] : [groupId];
  while (pending.length) {
    const id = pending.pop()!;
    if (selectedGroups.has(id)) continue;
    selectedGroups.add(id);
    pending.push(...groups.filter((group) => group.parentId === id).map((group) => group.id));
  }
  const term = query.trim().toLocaleLowerCase("vi");
  const matches = products.filter((product) =>
    (groupId === null || product.groupIds.some((id) => selectedGroups.has(id))) &&
    product.name.toLocaleLowerCase("vi").includes(term),
  );
  const pageCount = Math.ceil(matches.length / pageSize);
  const safePage = pageCount > 0 ? Math.min(page, pageCount - 1) : 0;
  const visibleProducts = matches.slice(safePage * pageSize, (safePage + 1) * pageSize);

  return (
    <>
      <input
        type="search"
        aria-label="Tìm sản phẩm"
        placeholder="Tìm sản phẩm"
        className={field}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setPage(0);
        }}
      />
      {matches.length === 0 ? <p className="text-muted">{term ? "Không tìm thấy sản phẩm phù hợp." : "Nhóm này chưa có sản phẩm. Bấm Đồng bộ website để cập nhật."}</p> : (
        <>
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Sản phẩm</th><th>Nhóm</th><th>Thuộc tính</th></tr></thead>
              <tbody>
                {visibleProducts.map((product) => (
                  <tr key={product.id} className="cursor-pointer hover:bg-raised" onClick={() => setSelected(product)}>
                    <td>
                      <a href={product.url} target="_blank" rel="noreferrer" className="link" onClick={(event) => event.stopPropagation()}>{product.name}</a>
                      <button type="button" className="link block text-xs" aria-label={`Xem chi tiết ${product.name}`} onClick={(event) => { event.stopPropagation(); setSelected(product); }}>Xem chi tiết</button>
                    </td>
                    <td>{product.groupIds.map((id) => names.get(id)).filter(Boolean).join(", ") || "—"}</td>
                    <td>{product.attributes.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            total={matches.length}
            page={safePage}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(0);
            }}
          />
        </>
      )}
      {selected && <ProductDrawer product={selected} close={() => setSelected(null)} />}
    </>
  );
}

function ProductDrawer({ product, close }: { product: ProductDto; close: () => void }) {
  const drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => { drawer.current?.showModal(); }, []);
  return (
    <dialog ref={drawer} aria-labelledby="product-name" className="catalog-drawer" onClose={close}>
      <div className="grid gap-4 p-5">
        <header className="flex items-start justify-between gap-3">
          <h2 id="product-name">{product.name}</h2>
          <button type="button" className={button} onClick={() => drawer.current?.close()}>Đóng</button>
        </header>
        <a href={product.url} target="_blank" rel="noreferrer" className="link">Mở trên website</a>
        <section className="grid gap-1">
          <h3>Mô tả</h3>
          <p className="whitespace-pre-wrap">{product.description || "Chưa có mô tả."}</p>
        </section>
        <section className="grid gap-1">
          <h3>Thuộc tính</h3>
          {product.attributes.length ? (
            <dl className="grid gap-2">
              {product.attributes.map((attribute, index) => (
                <div key={index} className="rounded-lg border p-2">
                  <dt className="font-semibold">{attribute.name}</dt>
                  <dd>{attribute.values.join(", ")}</dd>
                </div>
              ))}
            </dl>
          ) : <p>Chưa có thuộc tính.</p>}
        </section>
      </div>
    </dialog>
  );
}

function PostsPanel({ version, empty }: { version: number; empty: boolean }) {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  return (
    <Card title="Bài và trang trên website">
      <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); setQuery(input.trim()); }}>
        <input type="search" aria-label="Tìm bài và trang" placeholder="Nhập từ trong tiêu đề" className={`${field} min-w-0 flex-1`} value={input} onChange={(event) => {
          setInput(event.target.value);
          if (!event.target.value.trim()) setQuery("");
        }} />
        <button type="submit" className={button}>Tìm</button>
      </form>
      {query ? <PostResults key={`${query}:${version}`} query={query} /> : (
        <p className="text-muted">{empty ? EMPTY : "Nhập từ trong tiêu đề để tìm bài và trang."}</p>
      )}
    </Card>
  );
}

function PostResults({ query }: { query: string }) {
  const posts = useList(Posts, `catalog/posts?q=${encodeURIComponent(query)}`);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  if (posts.error) return <Problem message={posts.error} retry={posts.reload} />;
  if (!posts.data) return <Loading />;
  if (!posts.data.length) return <p className="text-muted">Chưa tìm thấy bài hoặc trang. Đồng bộ website để cập nhật dữ liệu.</p>;
  const pageCount = Math.ceil(posts.data.length / pageSize);
  const safePage = pageCount > 0 ? Math.min(page, pageCount - 1) : 0;
  const visiblePosts = posts.data.slice(safePage * pageSize, (safePage + 1) * pageSize);
  return (
    <>
      <ul className="space-y-2">
        {visiblePosts.map((post, index) => (
          <li key={`${post.url}-${index}`}><a href={post.url} target="_blank" rel="noreferrer" className="link">{post.title}</a></li>
        ))}
      </ul>
      <Pagination
        total={posts.data.length}
        page={safePage}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(0);
        }}
      />
    </>
  );
}

function CompanyForm() {
  const { data, error, reload } = useLoad(CompanyInfoSchema, "settings/company");
  return (
    <Card title="Thông tin công ty">
      {error && <Problem message={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data && data.brand === "Hupuna" && !data.contact && !data.deliveryAreas.length && !data.competitors.length && (
        <p className="text-muted">Đồng bộ website để tải dữ liệu, rồi điền thông tin công ty bên dưới.</p>
      )}
      {data && <CompanyFields initial={data} />}
    </Card>
  );
}

function CompanyFields({ initial }: { initial: CompanyInfo }) {
  const [brand, setBrand] = useState(initial.brand);
  const [contact, setContact] = useState(initial.contact);
  const [areas, setAreas] = useState(initial.deliveryAreas.join("\n"));
  const [facts, setFacts] = useState(initial.facts);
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
        jsonBody("PUT", { brand, contact, facts, deliveryAreas: areas.split("\n"), competitors: rivals.split("\n") }),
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
        <textarea className={field} rows={3} value={areas} onChange={(e) => setAreas(e.target.value)} />
      </label>
      <label className={label}>
        Đối thủ cần loại (tùy chọn)
        <textarea className={field} rows={3} value={rivals} onChange={(e) => setRivals(e.target.value)} />
      </label>
      <label className={`${label} sm:col-span-2`}>
        Bảng giá, quy cách, chính sách (dùng cho mọi bài)
        <textarea
          className={field}
          rows={8}
          maxLength={6000}
          value={facts}
          placeholder={"Thùng carton 3 lớp 20x15x10 cm: … đ/thùng, từ … thùng\nThời gian giao nội thành: … giờ\nĐổi trả trong … ngày"}
          onChange={(e) => setFacts(e.target.value)}
        />
        <span className="text-muted">Mỗi dòng một ý. AI chỉ viết giá và chính sách có ở đây, nên hãy sửa ngay khi thay đổi.</span>
      </label>
      <button type="submit" className={`${primary} justify-self-start`} disabled={busy}>
        {busy && <Spinner />}
        {busy ? "Đang lưu..." : "Lưu"}
      </button>
      {message && (
        <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "" : "text-danger"}`}>
          {message.ok ? <StatusBadge tone="done" label={message.text} /> : message.text}
        </p>
      )}
    </form>
  );
}
