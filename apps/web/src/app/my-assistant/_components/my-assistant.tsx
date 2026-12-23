"use client";

import { useEffect, useMemo, useState } from "react";
import { ClaudeStatusSchema, type ClaudeStatus } from "@seo/shared";
import { Spinner } from "../../_components/ui";
import { ownerCall, savedPassword } from "../_utils/owner-call";
import { LockScreen } from "./lock-screen";
import { Setup } from "./setup";
import { Workspace } from "./workspace";

export function MyAssistant() {
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<ClaudeStatus | null>(null);
  const [checking, setChecking] = useState(true);
  const [settings, setSettings] = useState(false);
  const call = useMemo(() => ownerCall(password), [password]);

  useEffect(() => {
    let active = true;
    async function reopen() {
      const saved = savedPassword.get();
      const found = saved ? await ownerCall(saved)(ClaudeStatusSchema, "status").catch(() => null) : null;
      if (!active) return;
      if (found) {
        setPassword(saved);
        setStatus(found);
      }
      setChecking(false);
    }
    void reopen();
    return () => {
      active = false;
    };
  }, []);

  if (checking) return <main className="grid flex-1 place-items-center"><Spinner label="Đang mở" /></main>;
  if (!status)
    return (
      <LockScreen
        onOpen={(typed, found) => {
          savedPassword.set(typed);
          setPassword(typed);
          setStatus(found);
        }}
      />
    );
  if (settings || !status.active || status.problem)
    return (
      <Setup
        status={status}
        call={call}
        onStatus={(next) => {
          // Stay on this page until "Bắt đầu", so the last step is seen turning green.
          setSettings(true);
          setStatus(next);
        }}
        onClose={() => setSettings(false)}
      />
    );
  return (
    <Workspace
      password={password}
      call={call}
      onSettings={() => setSettings(true)}
      onLock={() => {
        savedPassword.set("");
        setPassword("");
        setStatus(null);
      }}
    />
  );
}
