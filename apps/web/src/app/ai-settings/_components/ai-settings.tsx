"use client";

import { useCallback, useState } from "react";
import { AiSettingsDtoSchema, type AiSettingsDto } from "@seo/shared";
import { BeHttpError, callBe, errorMessage } from "@/lib/be-client";
import { Card, Spinner, field, primary } from "../../_components/ui";
import { FeatureModels } from "./feature-models";
import { ProviderForm } from "./provider-form";
import { ProviderRow } from "./provider-row";

type Schema<T> = { parse(data: unknown): T };
export type AdminCall = <T>(schema: Schema<T>, path: string, method?: string, body?: unknown) => Promise<T>;

export function AiSettings() {
  // Kept in memory only: closing or reloading the page locks it again.
  const [password, setPassword] = useState("");
  const [settings, setSettings] = useState<AiSettingsDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [tab, setTab] = useState<"providers" | "features">("providers");

  const call: AdminCall = useCallback(
    (schema, path, method = "GET", body) =>
      callBe(schema, `ai-settings${path}`, {
        method,
        headers: {
          // Headers carry only ASCII.
          "x-admin-password": encodeURIComponent(password),
          ...(body !== undefined && { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    [password],
  );

  async function unlock(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setSettings(await call(AiSettingsDtoSchema, ""));
    } catch (cause) {
      setError(
        cause instanceof BeHttpError && cause.status === 404
          ? "API đang chạy bản cũ, chưa có phần quản trị AI. Hãy deploy lại API."
          : errorMessage(cause),
      );
    } finally {
      setBusy(false);
    }
  }

  if (!settings)
    return (
      <Card title="Nhập mật khẩu quản trị">
        <form onSubmit={unlock} className="flex max-w-md flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            Mật khẩu
            <input
              className={field}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <button type="submit" className={`${primary} self-start`} disabled={busy}>
            {busy ? <Spinner label="Đang mở" /> : "Mở trang quản trị"}
          </button>
        </form>
      </Card>
    );

  const usable = settings.providers.filter((p) => p.hasKey && p.enabled).length;
  return (
    <>
      <div role="tablist" aria-label="Quản trị AI" className="flex flex-wrap gap-2">
        {([
          ["providers", `API key (${usable} đang dùng)`],
          ["features", "Model theo chức năng"],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? primary : "btn"}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "providers" ? (
        <>
          {adding ? (
            <ProviderForm
              call={call}
              onCancel={() => setAdding(false)}
              onSaved={(next) => {
                setSettings(next);
                setAdding(false);
              }}
            />
          ) : (
            <button type="button" className={`${primary} self-start`} onClick={() => setAdding(true)}>
              Thêm API key
            </button>
          )}
          <ul className="flex flex-col gap-3">
            {settings.providers.map((provider) => (
              <ProviderRow key={provider.id} provider={provider} call={call} onChange={setSettings} />
            ))}
          </ul>
        </>
      ) : (
        <FeatureModels settings={settings} call={call} onChange={setSettings} />
      )}
    </>
  );
}
