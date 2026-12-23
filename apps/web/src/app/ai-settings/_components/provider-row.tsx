"use client";

import { useState } from "react";
import {
  AiModelListSchema,
  AiModelTestResultSchema,
  AiSettingsDtoSchema,
  type AiModelTestResult,
  type AiProviderDto,
  type AiSettingsDto,
} from "@seo/shared";
import { errorMessage } from "@/lib/be-client";
import { Spinner, button, field, primary } from "../../_components/ui";
import type { AdminCall } from "./ai-settings";

const keyText = (p: AiProviderDto) => {
  if (p.keyBroken) return "Key đã lưu không đọc được nữa, hãy nhập lại";
  if (!p.hasKey) return "Chưa có key";
  const hint = p.keyHint ? ` ••••${p.keyHint}` : "";
  return p.keySource === "env" ? `Key đặt trên máy chủ${hint}` : `Key đã lưu${hint}`;
};

export function ProviderRow({
  provider,
  call,
  onChange,
}: {
  provider: AiProviderDto;
  call: AdminCall;
  onChange: (settings: AiSettingsDto) => void;
}) {
  const [open, setOpen] = useState(false);
  const [baseUrl, setBaseUrl] = useState(provider.baseUrl);
  const [apiKey, setApiKey] = useState("");
  const [models, setModels] = useState(provider.models.join("\n"));
  const [testModel, setTestModel] = useState(provider.models[0] ?? "");
  const [result, setResult] = useState<AiModelTestResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function run(name: string, action: () => Promise<void>) {
    setBusy(name);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }
  const path = `/providers/${provider.id}`;
  const showSaved = (next: AiSettingsDto) => {
    const saved = next.providers.find((p) => p.id === provider.id);
    if (saved) {
      setBaseUrl(saved.baseUrl);
      setModels(saved.models.join("\n"));
      setTestModel((current) => current || (saved.models[0] ?? ""));
    }
    setApiKey("");
    onChange(next);
  };
  const save = () =>
    run("save", async () => {
      showSaved(
        await call(AiSettingsDtoSchema, path, "PATCH", {
          models: models.split("\n").map((m) => m.trim()).filter(Boolean),
          ...(baseUrl.trim() !== provider.baseUrl && { baseUrl: baseUrl.trim() }),
          ...(apiKey.trim() && { apiKey }),
        }),
      );
    });
  const listId = `models-${provider.id}`;

  return (
    <li className="card flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">
            {provider.name}
            {!provider.enabled && <span className="ml-2 text-sm font-normal text-muted">Đang tắt</span>}
          </p>
          <p className="break-all text-sm text-muted">{provider.baseUrl}</p>
          <p className={`text-sm ${provider.keyBroken ? "text-danger" : "text-muted"}`}>{keyText(provider)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={button}
            disabled={busy !== null}
            onClick={() =>
              run("toggle", async () =>
                onChange(await call(AiSettingsDtoSchema, path, "PATCH", { enabled: !provider.enabled })),
              )
            }
          >
            {busy === "toggle" ? <Spinner /> : provider.enabled ? "Tắt" : "Bật"}
          </button>
          <button type="button" className={button} aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Đóng" : provider.hasKey ? "Sửa" : "Nhập key"}
          </button>
        </div>
      </div>

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}

      {open && (
        <div className="flex flex-col gap-4 border-t border-line pt-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              Base URL
              <input className={field} type="url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              API key mới
              <input
                className={field}
                type="password"
                autoComplete="off"
                value={apiKey}
                placeholder={provider.hasKey ? "Để trống nếu giữ key cũ" : ""}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </label>
          </div>
          <label className="flex flex-col gap-1 text-sm">
            Danh sách model (mỗi dòng một tên)
            <textarea className={field} rows={5} value={models} onChange={(e) => setModels(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primary} disabled={busy !== null} onClick={save}>
              {busy === "save" ? <Spinner label="Đang lưu" /> : "Lưu"}
            </button>
            <button
              type="button"
              className={button}
              disabled={busy !== null || !provider.hasKey}
              onClick={() =>
                run("models", async () => {
                  const found = await call(AiModelListSchema, `${path}/models`, "POST");
                  setModels(found.models.join("\n"));
                })
              }
            >
              {busy === "models" ? <Spinner label="Đang tải" /> : "Tải danh sách model"}
            </button>
            {(!provider.builtin || provider.customized) && (
              <button
                type="button"
                className={button}
                disabled={busy !== null}
                onClick={() => {
                  if (!confirming) return setConfirming(true);
                  void run("remove", async () => {
                    showSaved(await call(AiSettingsDtoSchema, path, "DELETE"));
                    setConfirming(false);
                  });
                }}
              >
                {provider.builtin
                  ? confirming ? "Bấm lần nữa để bỏ mọi thay đổi" : "Về cấu hình gốc"
                  : confirming ? "Bấm lần nữa để xóa hẳn" : "Xóa"}
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
              Thử một model (gọi thật một lượt ngắn, dùng key đã lưu)
              <input className={field} list={listId} value={testModel} onChange={(e) => setTestModel(e.target.value)} />
            </label>
            <datalist id={listId}>
              {provider.models.map((model) => <option key={model} value={model} />)}
            </datalist>
            <button
              type="button"
              className={button}
              disabled={busy !== null || !provider.hasKey || !testModel.trim()}
              onClick={() =>
                run("test", async () => {
                  setResult(null);
                  setResult(await call(AiModelTestResultSchema, `${path}/test`, "POST", { model: testModel.trim() }));
                })
              }
            >
              {busy === "test" ? <Spinner label="Đang thử" /> : "Thử"}
            </button>
          </div>
          {result && (
            <p role="status" className={`text-sm ${result.ok ? "text-emerald-700" : "text-danger"}`}>
              {result.message} · {(result.durationMs / 1000).toFixed(1)} giây
            </p>
          )}
        </div>
      )}
    </li>
  );
}
