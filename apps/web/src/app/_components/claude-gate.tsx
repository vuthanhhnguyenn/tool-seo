"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { onPasswordNeeded, savedPassword, type GateAnswer } from "@/lib/my-claude";
import { PasswordForm } from "../my-assistant/_components/lock-screen";
import { button } from "./ui";

type Asking = { host: Element; answer: (answer: GateAnswer) => void };

/** Asks for the password of the owner's Claude when an AI step needs it. Inside an open modal dialog, or it would be covered. */
export function ClaudeGate() {
  const [asking, setAsking] = useState<Asking | null>(null);

  useEffect(
    () =>
      onPasswordNeeded(
        () =>
          new Promise((resolve) => {
            const dialogs = document.querySelectorAll("dialog:modal");
            setAsking({
              host: dialogs[dialogs.length - 1] ?? document.body,
              answer: (answer) => {
                setAsking(null);
                resolve(answer);
              },
            });
          }),
      ),
    [],
  );

  if (!asking) return null;
  const { host, answer } = asking;
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Mở Claude của bạn"
      data-model-layer=""
      className="fixed inset-0 z-[80] grid place-items-center bg-black/40 p-4"
      onSubmit={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key !== "Escape") return;
        event.preventDefault();
        answer("cancelled");
      }}
      onMouseDown={(event) => event.target === event.currentTarget && answer("cancelled")}
    >
      <div className="flex w-full max-w-sm flex-col gap-3 card shadow-lg">
        <h2 className="text-lg">Mở Claude của bạn</h2>
        <p className="text-sm text-muted">Nhập mật khẩu trang Trợ lý riêng, một lần cho tới khi đóng tab. Claude chạy bằng gói thuê bao riêng của bạn.</p>
        <PasswordForm
          onOpen={(password) => {
            savedPassword.set(password);
            answer("opened");
          }}
        />
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" className={button} onClick={() => answer("shared")}>Dùng AI chung</button>
          <button type="button" className={button} onClick={() => answer("cancelled")}>Để sau</button>
        </div>
      </div>
    </div>,
    host,
  );
}
