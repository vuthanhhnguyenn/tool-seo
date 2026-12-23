"use client";

import { useState, type ReactNode } from "react";
import { ClaudeStatusSchema, type ClaudeStatus } from "@seo/shared";
import { errorMessage } from "@/lib/be-client";
import { Spinner } from "../../_components/ui";
import type { OwnerCall } from "../_utils/owner-call";
import { CopyButton } from "./copy-button";
import { Icon } from "./icon";

function Command({ text }: { text: string }) {
  return (
    <div className="mt-2 flex items-center gap-2 rounded-xl bg-raised py-1 pl-3.5 pr-1.5">
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap text-sm">{text}</code>
      <CopyButton compact label="Chép lệnh" text={text} />
    </div>
  );
}

function Step({ done, title, children }: { done: boolean; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3.5 px-5 py-4">
      <span aria-hidden="true" className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full transition-colors ${done ? "bg-emerald-600 text-white" : "border-2 border-line"}`}>
        {done && <Icon name="check" size={14} />}
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-base">{title}<span className="sr-only">{done ? ", đã xong" : ", chưa xong"}</span></h2>
        <div className="text-[15px] text-muted">{children}</div>
      </div>
    </li>
  );
}

/** What a plugin page has: installed or not, signed in or not, and the switch. */
export function Setup({ status, call, onStatus, onClose }: {
  status: ClaudeStatus;
  call: OwnerCall;
  onStatus: (status: ClaudeStatus) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = status.active && !status.problem;

  async function run(work: Promise<ClaudeStatus>) {
    setBusy(true);
    setError(null);
    try {
      onStatus(await work);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-6 px-4 py-10">
      <header className="text-center">
        <h1 className="text-[28px] leading-tight">Trợ lý riêng</h1>
        <p className="mt-2 text-muted text-balance">Chạy bằng Claude Code trên máy của bạn, dùng tài khoản Claude của bạn, không cần API key.</p>
      </header>

      <ol className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
        <Step done={status.installed} title="Cài Claude Code">
          {status.installed ? (
            <p>Phiên bản {status.version}</p>
          ) : (
            <>
              <p>Chạy lệnh này trên máy đang chạy API:</p>
              <Command text="npm install -g @anthropic-ai/claude-code" />
            </>
          )}
        </Step>
        <Step done={status.signedIn} title="Đăng nhập tài khoản Claude">
          {status.signedIn ? (
            <p>{status.method === "token" ? "Đã nhận token. Claude kiểm tra token khi bạn gửi câu hỏi đầu tiên." : <>{status.account ?? "Đã đăng nhập"}{status.plan && `, gói ${status.plan}`}</>}</p>
          ) : (
            <>
              {status.installed && status.problem && <p>{status.problem}</p>}
              <p>Chọn một trong hai cách. Trang này không nhận mật khẩu hay token Claude.</p>
              <h3 className="mt-3 text-[15px]">Cách 1: đăng nhập trên máy</h3>
              <p>Chạy lệnh trên máy đang chạy API rồi đăng nhập trong trình duyệt.</p>
              <Command text="claude auth login" />
              <h3 className="mt-4 text-[15px]">Cách 2: dùng token, hợp với máy chủ qua SSH</h3>
              <p>Chạy lệnh, mở đường dẫn nó in ra và đồng ý. Token có hạn một năm.</p>
              <Command text="claude setup-token" />
              <p className="mt-2">Dán token vào sau dấu bằng trong file <code>apps/api/.env</code>, viết liền một dòng, rồi khởi động lại API. Trên Render thì thêm biến này ở mục Environment và chạy lệnh trên máy cá nhân.</p>
              <Command text="CLAUDE_CODE_OAUTH_TOKEN=" />
            </>
          )}
        </Step>
        <li className="flex items-center gap-3.5 px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-base" id="plugin-switch">Bật trợ lý</h2>
            <p className="text-[15px] text-muted">Tắt thì mọi câu đang trả lời dừng lại, các cuộc trò chuyện vẫn giữ.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={status.active}
            aria-labelledby="plugin-switch"
            disabled={busy}
            onClick={() => run(call(ClaudeStatusSchema, "active", "PUT", { active: !status.active }))}
            className={`relative h-8 w-[52px] shrink-0 rounded-full transition-colors duration-300 disabled:opacity-60 ${status.active ? "bg-emerald-600" : "bg-slate-300"}`}
          >
            <span aria-hidden="true" className={`absolute left-0.5 top-0.5 size-7 rounded-full bg-white shadow transition-transform duration-300 ease-(--ease) ${status.active ? "translate-x-5" : ""}`} />
          </button>
        </li>
      </ol>

      {error && <p role="alert" className="text-center text-danger">{error}</p>}
      <div className="flex justify-center gap-2.5">
        <button type="button" className="btn rounded-full px-5" disabled={busy} onClick={() => run(call(ClaudeStatusSchema, "status?fresh=1"))}>
          {busy ? <Spinner label="Đang kiểm tra" /> : "Kiểm tra lại"}
        </button>
        {ready && <button type="button" className="btn btn-primary rounded-full px-5" onClick={onClose}>Bắt đầu</button>}
      </div>
    </main>
  );
}
