"use client";

import {
  AiModelSelectionSchema,
  WritingModelsResponseSchema,
  type AiModelSelection,
  type ClaudeModel,
} from "@seo/shared";
import { useEffect, useRef, useState } from "react";
import { useLoad } from "@/lib/use-load";
import { button, field } from "../../_components/ui";

const STORAGE_KEY = "seo.writing.aiModel";
const SYNC_EVENT = "seo:ai-model-change";

const KNOWN_LABELS: Record<string, { name: string; tag?: string }> = {
  "nvidia/nemotron-3-ultra-550b-a55b:free": { name: "Nemotron 3 Ultra 550B", tag: "Miễn phí" },
  "openai/gpt-4.1-mini": { name: "GPT-4.1 mini", tag: "Nhanh" },
  "openai/gpt-4o-mini": { name: "GPT-4o mini", tag: "Tiết kiệm" },
  "anthropic/claude-sonnet-4": { name: "Claude Sonnet 4", tag: "Chất lượng cao" },
  "anthropic/claude-sonnet-4-5": { name: "Claude Sonnet 4.5", tag: "Chất lượng cao" },
  "gemini-2.5-flash": { name: "Gemini 2.5 Flash", tag: "Miễn phí" },
  "gemini-2.5-pro": { name: "Gemini 2.5 Pro", tag: "Miễn phí" },
  "google/gemini-2.5-flash": { name: "Gemini 2.5 Flash", tag: "Nhanh" },
  "google/gemini-2.5-pro": { name: "Gemini 2.5 Pro", tag: "Chất lượng cao" },
  "openai/gpt-oss-120b": { name: "GPT-OSS 120B", tag: "Miễn phí" },
  "qwen/qwen3.8-27b": { name: "Qwen 3.8 27B", tag: "Miễn phí" },
};

export function readStoredAiModel(): AiModelSelection | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = AiModelSelectionSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeStoredAiModel(next: AiModelSelection | null): void {
  if (typeof window === "undefined") return;
  try {
    if (next) window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else window.sessionStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new CustomEvent(SYNC_EVENT));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function useAiModel(): [AiModelSelection | null, (next: AiModelSelection | null) => void] {
  const [selection, setSelectionState] = useState<AiModelSelection | null>(null);

  useEffect(() => {
    const sync = () => setSelectionState(readStoredAiModel());
    const timer = window.setTimeout(sync, 0);
    window.addEventListener(SYNC_EVENT, sync);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(SYNC_EVENT, sync);
    };
  }, []);

  function setSelection(next: AiModelSelection | null) {
    setSelectionState(next);
    writeStoredAiModel(next);
  }

  return [selection, setSelection];
}

function modelDisplay(model: string): { name: string; tag?: string } {
  const known = KNOWN_LABELS[model];
  if (known) return known;
  const raw = model.includes("/") ? model.split("/").slice(1).join("/") : model;
  const isFree = raw.endsWith(":free");
  const clean = raw.replace(/:free$/, "");
  return { name: clean, tag: isFree ? "Miễn phí" : undefined };
}

function providerLabel(id: string, name: string): string {
  if (id === "env") return "OpenRouter / Hệ thống";
  return name;
}

/** Models of the owner's Claude subscription. They run in "Trợ lý riêng", never in the shared writer. */
export const MY_CLAUDE: { id: ClaudeModel; name: string; tag: string }[] = [
  { id: "sonnet", name: "Claude Sonnet", tag: "Cân bằng" },
  { id: "opus", name: "Claude Opus", tag: "Kỹ nhất" },
  { id: "haiku", name: "Claude Haiku", tag: "Nhanh nhất" },
];

type Props = {
  /** Offers the owner's Claude next to the shared models. */
  mine?: { model: ClaudeModel | null; onChange: (model: ClaudeModel | null) => void };
  kind?: "planning" | "writing";
  compact?: boolean;
  disabled?: boolean;
  label?: string;
};

export function ModelPicker({ mine, kind = "writing", compact = false, disabled = false, label }: Props) {
  const models = useLoad(WritingModelsResponseSchema, "writing/articles/models");
  const [selection, setSelection] = useAiModel();
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [customProvider, setCustomProvider] = useState("env");
  const [customModel, setCustomModel] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setCustomOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        setCustomOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const data = models.data;
  const defaultModel = kind === "planning" ? data?.defaultPlanning : data?.defaultWriting;
  const providers = data?.providers ?? [];

  const myModel = MY_CLAUDE.find((m) => m.id === mine?.model);
  const activeInfo = myModel ?? (selection
    ? modelDisplay(selection.model)
    : defaultModel
      ? modelDisplay(defaultModel)
      : { name: "Mặc định hệ thống" });

  function pick(next: AiModelSelection | null) {
    setSelection(next);
    mine?.onChange(null);
    setOpen(false);
    setCustomOpen(false);
  }

  function applyCustom() {
    const clean = customModel.trim();
    if (!clean) return;
    const pid = providers.some((p) => p.id === customProvider) ? customProvider : (providers[0]?.id ?? "env");
    pick({ providerId: pid, model: clean });
    setCustomModel("");
  }

  const trigger = (
    <button
      type="button"
      aria-haspopup="listbox"
      aria-expanded={open}
      disabled={disabled || (!data && !mine)}
      onClick={(event) => {
        // 288px is the width of the list: near the right edge it opens to the left.
        setAlignRight(event.currentTarget.getBoundingClientRect().left + 288 > window.innerWidth - 8);
        setOpen(!open);
      }}
      title={myModel ? `${myModel.name}, gói Claude của bạn` : selection ? `${selection.providerId}: ${selection.model}` : defaultModel ? `Mặc định: ${defaultModel}` : "Chọn AI / Model"}
      className={
        compact
          ? "inline-flex h-9 max-w-[235px] items-center justify-between gap-2 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-text transition-colors hover:border-accent/60 hover:bg-raised/40 disabled:opacity-50"
          : "flex h-[42px] w-full items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 text-sm font-medium text-text transition-colors hover:border-accent/60 hover:bg-raised/40 disabled:opacity-50"
      }
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <span className={`h-2 w-2 shrink-0 rounded-full ${selection || myModel ? "bg-accent" : "bg-emerald-500"}`} aria-hidden="true" />
        <span className="truncate">
          {selection || myModel ? activeInfo.name : `Mặc định · ${activeInfo.name}`}
        </span>
      </span>
      <svg
        className={`h-3.5 w-3.5 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`}
        viewBox="0 0 20 20"
        fill="currentColor"
        aria-hidden="true"
      >
        <path
          fillRule="evenodd"
          d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
          clipRule="evenodd"
        />
      </svg>
    </button>
  );

  const popover = open && (data || mine) && (
    <div
      role="listbox"
      aria-label="Danh sách AI và Model"
      className={`absolute ${alignRight ? "right-0" : "left-0"} top-[calc(100%+6px)] z-50 w-72 max-w-[90vw] overflow-hidden rounded-xl border border-line bg-surface shadow-lg`}
    >
      <div className="max-h-80 overflow-y-auto p-1.5">
        {/* Default option */}
        <button
          type="button"
          onClick={() => pick(null)}
          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
            selection === null && !myModel
              ? "bg-blue-50 text-accent dark:bg-blue-950/50"
              : "text-text hover:bg-raised"
          }`}
        >
          <div className="min-w-0">
            <div className="font-semibold">Mặc định hệ thống</div>
            {defaultModel && (
              <div className="truncate text-[11px] text-muted">{modelDisplay(defaultModel).name}</div>
            )}
          </div>
          {selection === null && !myModel && <span className="shrink-0 text-xs font-bold text-accent">✓</span>}
        </button>

        {mine && (
          <div className="mt-1.5 border-t border-line/70 pt-1.5">
            <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted">Claude của bạn (setup-token)</div>
            {MY_CLAUDE.map((m) => (
              <button
                key={m.id}
                type="button"
                role="option"
                aria-selected={m.id === mine.model}
                onClick={() => {
                  mine.onChange(m.id);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                  m.id === mine.model ? "bg-blue-50 font-semibold text-accent dark:bg-blue-950/50" : "text-text hover:bg-raised"
                }`}
              >
                <span className="truncate">{m.name}</span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <span className="rounded-full bg-raised px-1.5 py-0.5 text-[10px] font-medium text-muted">{m.tag}</span>
                  {m.id === mine.model && <span className="font-bold text-accent">✓</span>}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Providers & models */}
        {providers.map((provider) => (
          <div key={provider.id} className="mt-1.5 border-t border-line/70 pt-1.5">
            <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
              {providerLabel(provider.id, provider.name)}
            </div>
            <div className="flex flex-col gap-0.5">
              {provider.models.map((m) => {
                const info = modelDisplay(m);
                const isSelected = !myModel && selection?.providerId === provider.id && selection?.model === m;
                return (
                  <button
                    key={`${provider.id}::${m}`}
                    type="button"
                    onClick={() => pick({ providerId: provider.id, model: m })}
                    title={m}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                      isSelected
                        ? "bg-blue-50 font-semibold text-accent dark:bg-blue-950/50"
                        : "text-text hover:bg-raised"
                    }`}
                  >
                    <span className="truncate">{info.name}</span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {info.tag && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                            info.tag === "Miễn phí"
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : "bg-raised text-muted"
                          }`}
                        >
                          {info.tag}
                        </span>
                      )}
                      {isSelected && <span className="font-bold text-accent">✓</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Custom model footer */}
      <div className="border-t border-line bg-raised/30 p-2">
        {!customOpen ? (
          <button
            type="button"
            onClick={() => {
              setCustomProvider(selection?.providerId ?? providers[0]?.id ?? "env");
              setCustomModel(selection?.model ?? "");
              setCustomOpen(true);
            }}
            className="w-full rounded-lg px-2 py-1 text-left text-xs font-medium text-accent hover:bg-raised"
          >
            + Nhập mã model khác…
          </button>
        ) : (
          <div className="flex flex-col gap-1.5">
            {providers.length > 1 && (
              <select
                aria-label="Chọn nhà cung cấp AI"
                value={customProvider}
                onChange={(e) => setCustomProvider(e.target.value)}
                className={`${field} !py-1 text-xs`}
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {providerLabel(p.id, p.name)}
                  </option>
                ))}
              </select>
            )}
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    applyCustom();
                  }
                }}
                placeholder="vd: anthropic/claude-sonnet-4"
                className={`${field} min-w-0 flex-1 !py-1 text-xs`}
              />
              <button
                type="button"
                className={`${button} !min-h-0 !px-2.5 !py-1 text-xs`}
                disabled={!customModel.trim()}
                onClick={applyCustom}
              >
                Dùng
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (compact) {
    return (
      <div ref={containerRef} className="relative inline-flex items-center gap-1.5">
        <span className="text-xs font-medium text-muted">AI:</span>
        {trigger}
        {popover}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative flex flex-col gap-1 text-sm">
      <span className="font-medium">{label ?? "Model AI"}</span>
      {trigger}
      {popover}
    </div>
  );
}
