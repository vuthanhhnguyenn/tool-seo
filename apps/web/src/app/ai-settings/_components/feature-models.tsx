"use client";

import { useState } from "react";
import {
  AI_FEATURES,
  AiSettingsDtoSchema,
  isWriterFeature,
  type AiFeature,
  type AiModelRef,
  type AiSettingsDto,
} from "@seo/shared";
import { errorMessage } from "@/lib/be-client";
import { Card, Spinner, button, field, primary } from "../../_components/ui";
import type { AdminCall } from "./ai-settings";

const GROUPS = [...new Set(AI_FEATURES.map((f) => f.group))];
const MODE_NOTE: Record<AiFeature["mode"], string> = {
  fallback: "Model đầu lỗi thì chuyển sang model kế tiếp.",
  parallel: "Tất cả model cùng chạy.",
  single: "Dùng một model.",
};

type Props = { settings: AiSettingsDto; call: AdminCall; onChange: (settings: AiSettingsDto) => void };

export function FeatureModels(props: Props) {
  return GROUPS.map((group) => (
    <Card key={group} title={group}>
      <ul className="flex flex-col divide-y divide-line">
        {AI_FEATURES.filter((f) => f.group === group).map((feature) => (
          <FeatureRow key={feature.id} feature={feature} {...props} />
        ))}
      </ul>
    </Card>
  ));
}

const same = (a: AiModelRef[], b: AiModelRef[]) =>
  a.length === b.length && a.every((ref, i) => ref.providerId === b[i].providerId && ref.model === b[i].model);

function FeatureRow({ feature, settings, call, onChange }: Props & { feature: AiFeature }) {
  const saved = settings.routes[feature.id] ?? [];
  const [draft, setDraft] = useState<AiModelRef[]>(saved);
  const [providerId, setProviderId] = useState("");
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const writer = isWriterFeature(feature.id);
  const providers = settings.providers.filter(
    (p) => p.enabled && p.hasKey && (!writer || (p.kind === "anthropic" && p.keySource === "saved")),
  );
  const provider = providers.find((p) => p.id === providerId) ?? providers[0];
  const full = feature.mode === "single" ? draft.length >= 1 : draft.length >= 8;
  const listId = `feature-models-${feature.id}`;

  function add() {
    const next = { providerId: provider.id, model: model.trim() };
    if (!draft.some((ref) => same([ref], [next]))) setDraft([...draft, next]);
    setModel("");
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      onChange(await call(AiSettingsDtoSchema, `/routes/${feature.id}`, "PUT", { models: draft }));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const empty = writer
    ? "Đang dùng model đặt trên máy chủ Writer."
    : feature.id === "default"
      ? "Đang thử lần lượt mọi nhà cung cấp có key."
      : feature.mode === "parallel"
        ? "Đang dùng mọi nhà cung cấp có key."
        : "Đang dùng model mặc định.";

  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div>
        <p className="font-medium">{feature.label}</p>
        <p className="text-sm text-muted">{feature.description} {MODE_NOTE[feature.mode]}</p>
      </div>

      {draft.length === 0 ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {draft.map((ref, index) => {
            const owner = settings.providers.find((p) => p.id === ref.providerId);
            const off = !owner?.enabled || !owner.hasKey;
            const label = `${owner?.name ?? ref.providerId} · ${ref.model}`;
            return (
              <li key={`${ref.providerId} ${ref.model}`} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 break-all">
                  {feature.mode === "fallback" && `${index + 1}. `}{label}
                  {off && <span className="ml-2 text-danger">Nhà cung cấp đang tắt hoặc thiếu key</span>}
                </span>
                {feature.mode === "fallback" && index > 0 && (
                  <button
                    type="button"
                    className={button}
                    aria-label={`Đưa ${label} lên trước`}
                    onClick={() => setDraft(draft.with(index - 1, ref).with(index, draft[index - 1]))}
                  >
                    Lên
                  </button>
                )}
                <button
                  type="button"
                  className={button}
                  aria-label={`Bỏ ${label}`}
                  onClick={() => setDraft(draft.filter((_, i) => i !== index))}
                >
                  Bỏ
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {!full &&
        (provider ? (
          <div className="flex flex-wrap items-center gap-2">
            <select
              className={`${field} sm:max-w-52`}
              aria-label={`Nhà cung cấp cho ${feature.label}`}
              value={provider.id}
              onChange={(e) => {
                setProviderId(e.target.value);
                setModel("");
              }}
            >
              {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input
              className={`${field} min-w-0 flex-1`}
              aria-label={`Model cho ${feature.label}`}
              placeholder="Chọn hoặc gõ tên model"
              list={listId}
              value={model}
              onChange={(e) => setModel(e.target.value)}
            />
            <datalist id={listId}>
              {provider.models.map((m) => <option key={m} value={m} />)}
            </datalist>
            <button type="button" className={button} disabled={!model.trim()} onClick={add}>Thêm model</button>
          </div>
        ) : (
          <p className="text-sm text-muted">
            {writer
              ? "Muốn đổi model, hãy nhập một API key kiểu Anthropic ở tab API key."
              : "Chưa có API key nào dùng được."}
          </p>
        ))}

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {!same(draft, saved) && (
        <div className="flex gap-2">
          <button type="button" className={primary} disabled={busy} onClick={save}>
            {busy ? <Spinner label="Đang lưu" /> : "Lưu thay đổi"}
          </button>
          <button type="button" className={button} disabled={busy} onClick={() => setDraft(saved)}>Hoàn tác</button>
        </div>
      )}
    </li>
  );
}
