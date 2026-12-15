"use client"; // the site products one article may use: loaded and saved from the browser

import { ArticleProductListSchema } from "@seo/shared";
import { useState } from "react";
import { z } from "zod";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody, useLoad } from "@/lib/use-load";
import { button, field, Problem, Spinner } from "../../../_components/ui";
import { ArticleDetailSchema, type ArticleDetail } from "../../_utils/article-contract";
import { formatPrice, nextProductIds, searchProducts } from "../_utils/product-picker";

const CatalogNames = z.array(z.object({ id: z.number(), name: z.string() }));

type Props = { detail: ArticleDetail; patch: (part: Partial<ArticleDetail>) => void };

export function ProductPicker({ detail, patch }: Props) {
  const base = `writing/articles/${detail.id}/products`;
  const loaded = useLoad(ArticleProductListSchema, base);
  const list = loaded.data;
  const [actionError, setActionError] = useState<string | null>(null);
  const error = actionError ?? loaded.error;
  const [saving, setSaving] = useState(false);
  const [changed, setChanged] = useState(false);
  const [catalog, setCatalog] = useState<z.infer<typeof CatalogNames> | null>(null);
  const [query, setQuery] = useState("");

  async function save(action: Parameters<typeof nextProductIds>[1]) {
    if (!list) return;
    setSaving(true); setActionError(null);
    try {
      const next = await callBe(ArticleDetailSchema, base, jsonBody("PUT", { productIds: nextProductIds(list.storedIds ?? list.items.map((i) => i.id), action) }));
      patch({ productIds: next.productIds });
      setChanged(true);
      setQuery("");
      loaded.reload();
    } catch (cause) { setActionError(errorMessage(cause)); } finally { setSaving(false); }
  }

  // The whole catalog is large: it is fetched the first time the search box is used.
  async function loadCatalog() {
    if (catalog) return;
    try { setCatalog(await callBe(CatalogNames, "catalog/products")); }
    catch (cause) { setActionError(errorMessage(cause)); }
  }

  const used = list?.items.map((i) => i.id) ?? [];
  const results = catalog ? searchProducts(catalog, query, used) : [];

  return (
    <div className="grid gap-2 rounded-lg border border-line bg-raised/50 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">Sản phẩm dùng cho bài</span>
        {list && <span className={list.auto ? "badge badge-blue" : "badge"}>{list.auto ? "tự chọn" : "đã sửa"}</span>}
        {saving && <Spinner />}
        {list && !list.auto && (
          <button type="button" className="ml-auto text-xs font-medium text-accent hover:underline" disabled={saving} onClick={() => void save({ reset: true })}>
            Về tự chọn
          </button>
        )}
      </div>
      {error && <Problem message={error} retry={() => { setActionError(null); loaded.reload(); }} />}
      {!list && !error && <p className="text-muted">Đang tải…</p>}
      {list && list.items.length === 0 && (
        <p className="text-muted">{list.auto ? "Chưa có sản phẩm khớp. Nếu chưa có dữ liệu, đồng bộ ở màn Website." : "Chưa chọn sản phẩm nào."}</p>
      )}
      {list?.items.map((item) => (
        <div key={item.id} className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate">{item.name}</span>
          <span className="text-xs text-muted">{formatPrice(item.price)}</span>
          {item.syncedAt && <span className="text-xs text-muted">đồng bộ {new Date(item.syncedAt).toLocaleDateString("vi-VN")}</span>}
          <button type="button" className={button} disabled={saving} aria-label={`Bỏ ${item.name}`} onClick={() => void save({ remove: item.id })}>Bỏ</button>
        </div>
      ))}
      <input
        type="search" aria-label="Thêm sản phẩm" className={field} placeholder="Tìm sản phẩm để thêm…"
        value={query} onFocus={() => void loadCatalog()} onChange={(e) => setQuery(e.target.value)}
      />
      {results.map((item) => (
        <button key={item.id} type="button" className="text-left hover:underline" disabled={saving} onClick={() => void save({ add: item.id })}>
          + {item.name}
        </button>
      ))}
      {changed && detail.outline && <p className="text-xs text-muted">Tạo lại dàn ý để danh sách mới có hiệu lực.</p>}
    </div>
  );
}
