"use client";

import { useState } from "react";
import { AiSettingsDtoSchema, type AiProviderKind, type AiSettingsDto } from "@seo/shared";
import { errorMessage } from "@/lib/be-client";
import { Card, Spinner, button, field, primary } from "../../_components/ui";
import type { AdminCall } from "./ai-settings";

const PRESETS: { label: string; kind: AiProviderKind; baseUrl: string }[] = [
  { label: "OpenAI", kind: "openai", baseUrl: "https://api.openai.com/v1" },
  { label: "Claude (Anthropic)", kind: "anthropic", baseUrl: "https://api.anthropic.com" },
  { label: "Gemini", kind: "openai", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai" },
  { label: "OpenRouter", kind: "openai", baseUrl: "https://openrouter.ai/api/v1" },
  { label: "Groq", kind: "openai", baseUrl: "https://api.groq.com/openai/v1" },
  { label: "DeepSeek", kind: "openai", baseUrl: "https://api.deepseek.com/v1" },
];

export function ProviderForm({
  call,
  onCancel,
  onSaved,
}: {
  call: AdminCall;
  onCancel: () => void;
  onSaved: (settings: AiSettingsDto) => void;
}) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<AiProviderKind>("openai");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSaved(await call(AiSettingsDtoSchema, "/providers", "POST", { name, kind, baseUrl, apiKey }));
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  return (
    <Card title="Thêm API key">
      <form onSubmit={save} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">Điền nhanh:</span>
          {PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className={button}
              onClick={() => {
                setName(preset.label);
                setKind(preset.kind);
                setBaseUrl(preset.baseUrl);
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            Tên
            <input className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Kiểu API
            <select className={field} value={kind} onChange={(e) => setKind(e.target.value as AiProviderKind)}>
              <option value="openai">Tương thích OpenAI</option>
              <option value="anthropic">Anthropic (cần cho phần viết bài)</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Base URL
            <input
              className={field}
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://…"
              required
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            API key
            <input
              className={field}
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              required
            />
          </label>
        </div>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex gap-2">
          <button type="submit" className={primary} disabled={busy}>
            {busy ? <Spinner label="Đang lưu" /> : "Lưu key"}
          </button>
          <button type="button" className={button} onClick={onCancel} disabled={busy}>Hủy</button>
        </div>
      </form>
    </Card>
  );
}
