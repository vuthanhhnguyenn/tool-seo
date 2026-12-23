"use client";

import { useState } from "react";
import { ClaudeStatusSchema, type ClaudeStatus } from "@seo/shared";
import { BeHttpError, errorMessage } from "@/lib/be-client";
import { Spinner } from "../../_components/ui";
import { ownerCall } from "../_utils/owner-call";
import { Icon } from "./icon";

export function PasswordForm({ onOpen, label = "Mở" }: { onOpen: (password: string, status: ClaudeStatus) => void; label?: string }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onOpen(password, await ownerCall(password)(ClaudeStatusSchema, "status?fresh=1"));
    } catch (cause) {
      setError(cause instanceof BeHttpError && cause.status === 404 ? "API đang chạy bản cũ, chưa có trợ lý riêng. Hãy cập nhật API." : errorMessage(cause));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={open} className="flex w-full flex-col gap-3">
      <input
        type="password"
        autoComplete="current-password"
        aria-label="Mật khẩu trợ lý riêng"
        aria-invalid={error ? true : undefined}
        placeholder="Mật khẩu"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        className="field h-12 rounded-2xl text-center text-[16px]"
        required
      />
      <button type="submit" className="btn btn-primary h-12 rounded-2xl text-[16px]" disabled={busy}>
        {busy ? <Spinner label="Đang mở" /> : label}
      </button>
      {error && <p role="alert" className="text-danger">{error}</p>}
    </form>
  );
}

export function LockScreen({ onOpen }: { onOpen: (password: string, status: ClaudeStatus) => void }) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-5 px-4 py-10 text-center">
      <span className="grid size-14 place-items-center rounded-2xl bg-surface text-accent shadow-(--glow-soft)"><Icon name="lock" size={26} /></span>
      <div>
        <h1 className="text-[26px] leading-tight">Trợ lý riêng</h1>
        <p className="mt-1.5 text-muted">Chỉ chủ tài khoản Claude dùng được trang này.</p>
      </div>
      <PasswordForm onOpen={onOpen} />
    </main>
  );
}
