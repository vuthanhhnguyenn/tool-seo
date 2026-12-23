"use client";

import { useEffect, useMemo, useState } from "react";
import { ClaudeStatusSchema, type ClaudeStatus } from "@seo/shared";
import { Spinner } from "../../_components/ui";
import { ownerCall, savedPassword } from "../_utils/owner-call";
import { LockScreen } from "./lock-screen";
import { readTab, Settings, type SettingsTab } from "./settings";
import { Setup } from "./setup";
import { Workspace } from "./workspace";

export function MyAssistant() {
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<ClaudeStatus | null>(null);
  const [checking, setChecking] = useState(true);
  // "?muc=quyen" opens a settings page directly.
  const [settings, setSettings] = useState<SettingsTab | null>(() => (typeof window === "undefined" ? null : readTab(window.location.search)));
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
  const setup = (
    <Setup
      status={status}
      call={call}
      onStatus={(next) => {
        // Stay on this page until "Bắt đầu", so the last step is seen turning green.
        setSettings("ket-noi");
        setStatus(next);
      }}
      onClose={() => setSettings(null)}
    />
  );
  // Nothing else works before Claude is connected.
  if (!status.active || status.problem) return setup;
  if (settings)
    return <Settings tab={settings} onTab={setSettings} onClose={() => setSettings(null)} call={call} connection={setup} />;
  return (
    <Workspace
      password={password}
      call={call}
      onSettings={setSettings}
      onLock={() => {
        savedPassword.set("");
        setPassword("");
        setStatus(null);
      }}
    />
  );
}
