"use client";

import {
  SemanticKeywordPackSchema,
  type SemanticKeywordCategory,
  type SemanticKeywordKind,
  type SemanticKeywordPack,
} from "@seo/shared";
import { useEffect, useMemo, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";

const CATEGORY_META: Record<
  SemanticKeywordCategory,
  { label: string; cls: string }
> = {
  spec_material: {
    label: "Chất liệu & Thông số",
    cls: "bg-blue-50 text-blue-800 border-blue-200",
  },
  application: {
    label: "Ứng dụng & Ngành nghề",
    cls: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  benefit_feature: {
    label: "Đặc tính & Lợi ích",
    cls: "bg-amber-50 text-amber-800 border-amber-200",
  },
  synonym_context: {
    label: "Từ đồng nghĩa & Ngữ cảnh",
    cls: "bg-purple-50 text-purple-800 border-purple-200",
  },
};

export function SemanticKeywordsPanel({
  runId,
  initialPack,
  onUpdated,
  onError,
  onNotice,
}: {
  runId: number;
  initialPack: SemanticKeywordPack | null;
  onUpdated: () => void;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
}) {
  const [localPack, setLocalPack] = useState<SemanticKeywordPack | null>(null);
  const pack =
    localPack && localPack.runId === runId ? localPack : initialPack;
  const setPack = setLocalPack;
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);

  const [manualTerm, setManualTerm] = useState("");
  const [manualKind, setManualKind] = useState<SemanticKeywordKind>("semantic");
  const [manualCat, setManualCat] =
    useState<SemanticKeywordCategory>("synonym_context");

  // Auto-load & extract free LSI from crawled pages if pack is not yet loaded
  useEffect(() => {
    if (initialPack) return;
    let cancelled = false;
    const id = globalThis.setTimeout(() => {
      setLoading(true);
      callBe(
        SemanticKeywordPackSchema.nullable(),
        `competitors/runs/${runId}/semantic-keywords`,
      )
        .then((res) => {
          if (!cancelled) {
            setLocalPack(res);
            if (res) onUpdated();
          }
        })
        .catch((cause) => {
          if (!cancelled) onError(errorMessage(cause));
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 0);
    return () => {
      cancelled = true;
      globalThis.clearTimeout(id);
    };
  }, [runId, initialPack, onUpdated, onError]);

  const items = useMemo(() => pack?.items ?? [], [pack]);
  const lsiItems = useMemo(
    () => items.filter((i) => i.kind === "lsi"),
    [items],
  );
  const semanticItems = useMemo(
    () => items.filter((i) => i.kind === "semantic"),
    [items],
  );
  const selectedCount = useMemo(
    () => items.filter((i) => i.selected).length,
    [items],
  );

  async function toggleItem(id: string) {
    if (!pack) return;
    const nextSelectedIds = pack.items
      .filter((i) => (i.id === id ? !i.selected : i.selected))
      .map((i) => i.id);
    setSaving(true);
    try {
      const updated = await callBe(
        SemanticKeywordPackSchema,
        `competitors/runs/${runId}/semantic-keywords`,
        jsonBody("PATCH", { selectedIds: nextSelectedIds }),
      );
      setPack(updated);
      onUpdated();
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  async function removeItem(id: string) {
    setSaving(true);
    try {
      const updated = await callBe(
        SemanticKeywordPackSchema,
        `competitors/runs/${runId}/semantic-keywords`,
        jsonBody("PATCH", { removeIds: [id] }),
      );
      setPack(updated);
      onUpdated();
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  async function handleGenerateAi() {
    setGenerating(true);
    try {
      const updated = await callBe(
        SemanticKeywordPackSchema,
        `competitors/runs/${runId}/semantic-keywords/generate`,
        jsonBody("POST", {}),
      );
      setPack(updated);
      onNotice(
        `Đã tổng hợp ${updated.items.length} từ khóa LSI & Semantic (có thể tick chọn để đẩy sang Dàn ý & Viết bài).`,
      );
      onUpdated();
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setGenerating(false);
    }
  }

  async function handleAddManual() {
    const terms = manualTerm
      .split(/\r?\n|,/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (terms.length === 0) return;
    setSaving(true);
    try {
      const updated = await callBe(
        SemanticKeywordPackSchema,
        `competitors/runs/${runId}/semantic-keywords`,
        jsonBody("PATCH", {
          addManual: terms.map((term) => ({
            term,
            kind: manualKind,
            category: manualCat,
          })),
        }),
      );
      setPack(updated);
      setManualTerm("");
      onNotice(`Đã thêm ${terms.length} từ khóa ${manualKind.toUpperCase()}.`);
      onUpdated();
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Header card */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e1e4ed] bg-white p-4">
        <div>
          <h3 className="text-base font-semibold text-[#1f2230]">
            Từ khóa ngữ nghĩa: LSI &amp; Semantic ({selectedCount}/{items.length}{" "}
            đã chọn)
          </h3>
          <p className="mt-0.5 text-xs text-[#686b7a]">
            LSI rút tự động từ nội dung 20 trang đối thủ (không tốn AI); Semantic
            mở rộng ngữ cảnh &amp; thực thể chuyên sâu. Các cụm bạn tick chọn sẽ
            tự động đi theo sang <strong>Dàn ý tham khảo</strong> và{" "}
            <strong>Viết bài</strong>.
          </p>
        </div>
        <button
          type="button"
          disabled={generating || loading}
          onClick={() => void handleGenerateAi()}
          className="rounded-lg bg-[#5264ed] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#4153db] disabled:opacity-50"
        >
          {generating
            ? "Đang phân tích Semantic bằng AI..."
            : semanticItems.length > 0
              ? "Tạo lại Semantic bằng AI"
              : "Bổ sung Semantic bằng AI (1 lượt nhẹ)"}
        </button>
      </div>

      {loading ? (
        <div className="rounded-xl border border-[#e1e4ed] bg-white p-8 text-center text-sm text-[#686b7a]">
          Đang trích xuất cụm từ LSI từ các trang đối thủ...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Block 1: LSI from competitors */}
          <section className="rounded-xl border border-[#e1e4ed] bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold text-[#1f2230]">
                  1. LSI Keyword từ đối thủ ({lsiItems.length})
                </h4>
                <p className="text-xs text-[#737687]">
                  Cụm từ xuất hiện lặp lại nhiều trên các trang đối thủ top đầu.
                  Bấm vào chip để chọn/bỏ chọn.
                </p>
              </div>
            </div>
            {lsiItems.length === 0 ? (
              <p className="mt-4 text-xs text-[#737687]">
                Chưa có dữ liệu LSI (cần crawl ít nhất 1 trang đối thủ).
              </p>
            ) : (
              <div className="mt-3 flex flex-wrap gap-2">
                {lsiItems.map((item) => (
                  <div
                    key={item.id}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition ${
                      item.selected
                        ? "border-[#5264ed] bg-[#eef1ff] font-medium text-[#2f3eb8]"
                        : "border-[#dfe2ec] bg-white text-[#55596a] opacity-70 hover:opacity-100"
                    }`}
                  >
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void toggleItem(item.id)}
                      className="flex items-center gap-1.5 text-left"
                      title={item.reason ?? undefined}
                    >
                      <span>{item.selected ? "✓" : "+"}</span>
                      <span>{item.term}</span>
                      {item.pageCount > 0 && (
                        <span className="rounded bg-white/80 px-1.5 py-0.5 text-[10px] text-[#55596a]">
                          {item.pageCount}/{item.totalPages} trang
                        </span>
                      )}
                    </button>
                    {item.source === "manual" && (
                      <button
                        type="button"
                        onClick={() => void removeItem(item.id)}
                        className="ml-0.5 text-[#737687] hover:text-red-600"
                        aria-label={`Xóa ${item.term}`}
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Block 2: Semantic / Entity grouped by category */}
          <section className="rounded-xl border border-[#e1e4ed] bg-white p-4">
            <div>
              <h4 className="text-sm font-semibold text-[#1f2230]">
                2. Semantic Keyword &amp; Thực thể ({semanticItems.length})
              </h4>
              <p className="text-xs text-[#737687]">
                Nhóm từ ngữ nghĩa mở rộng theo chuyên môn bao bì Hupuna để tăng
                chiều sâu bài viết.
              </p>
            </div>
            {semanticItems.length === 0 ? (
              <p className="mt-4 text-xs text-[#737687]">
                Chưa có từ khóa Semantic. Bấm nút{" "}
                <strong>“Bổ sung Semantic bằng AI”</strong> ở trên để tự động
                gợi ý 12–18 cụm từ theo 4 nhóm ngữ cảnh.
              </p>
            ) : (
              <div className="mt-3 flex flex-col gap-3">
                {(
                  [
                    "spec_material",
                    "application",
                    "benefit_feature",
                    "synonym_context",
                  ] as SemanticKeywordCategory[]
                ).map((cat) => {
                  const list = semanticItems.filter((i) => i.category === cat);
                  if (list.length === 0) return null;
                  return (
                    <div key={cat}>
                      <span
                        className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${CATEGORY_META[cat].cls}`}
                      >
                        {CATEGORY_META[cat].label} ({list.length})
                      </span>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {list.map((item) => (
                          <div
                            key={item.id}
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition ${
                              item.selected
                                ? "border-emerald-500 bg-emerald-50 font-medium text-emerald-900"
                                : "border-[#dfe2ec] bg-white text-[#55596a] opacity-70 hover:opacity-100"
                            }`}
                          >
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void toggleItem(item.id)}
                              title={item.reason ?? undefined}
                              className="flex items-center gap-1"
                            >
                              <span>{item.selected ? "✓" : "+"}</span>
                              <span>{item.term}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void removeItem(item.id)}
                              className="ml-0.5 text-[#737687] hover:text-red-600"
                              aria-label={`Xóa ${item.term}`}
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Add manual LSI / Semantic */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#e1e4ed] bg-white p-3.5">
        <select
          value={manualKind}
          onChange={(e) => setManualKind(e.target.value as SemanticKeywordKind)}
          className="rounded-lg border border-[#d6dae6] bg-white px-2.5 py-1.5 text-xs font-medium"
        >
          <option value="semantic">Semantic</option>
          <option value="lsi">LSI</option>
        </select>
        <select
          value={manualCat}
          onChange={(e) =>
            setManualCat(e.target.value as SemanticKeywordCategory)
          }
          className="rounded-lg border border-[#d6dae6] bg-white px-2.5 py-1.5 text-xs"
        >
          {(Object.keys(CATEGORY_META) as SemanticKeywordCategory[]).map(
            (c) => (
              <option key={c} value={c}>
                {CATEGORY_META[c].label}
              </option>
            ),
          )}
        </select>
        <input
          type="text"
          value={manualTerm}
          onChange={(e) => setManualTerm(e.target.value)}
          placeholder="Thêm từ LSI / Semantic thủ công (ngăn cách bằng dấu phẩy)..."
          className="min-w-[220px] flex-1 rounded-lg border border-[#d6dae6] px-3 py-1.5 text-xs"
        />
        <button
          type="button"
          disabled={saving || !manualTerm.trim()}
          onClick={() => void handleAddManual()}
          className="rounded-lg border border-[#cfd5fb] bg-[#eef1ff] px-3 py-1.5 text-xs font-semibold text-[#4556d6] hover:bg-[#e3e8ff] disabled:opacity-50"
        >
          + Thêm
        </button>
      </div>
    </div>
  );
}
