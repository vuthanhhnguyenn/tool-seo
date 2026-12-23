"use client";

import { useEffect, type ReactNode } from "react";
import type { OwnerCall } from "../_utils/owner-call";
import { Icon } from "./icon";
import { Permissions } from "./permissions";
import { Skills } from "./skills";

const TABS = [
  { id: "quyen", label: "Quyền" },
  { id: "skill", label: "Skill" },
  { id: "ket-noi", label: "Kết nối" },
] as const;
export type SettingsTab = (typeof TABS)[number]["id"];

export const readTab = (search: string): SettingsTab | null => TABS.find((t) => t.id === new URLSearchParams(search).get("muc"))?.id ?? null;

function setAddress(tab: SettingsTab | null) {
  const url = new URL(window.location.href);
  if (tab) url.searchParams.set("muc", tab);
  else url.searchParams.delete("muc");
  window.history.replaceState(null, "", url);
}

export function Settings({ tab, onTab, onClose, call, connection }: {
  tab: SettingsTab;
  onTab: (tab: SettingsTab) => void;
  onClose: () => void;
  call: OwnerCall;
  connection: ReactNode;
}) {
  useEffect(() => {
    setAddress(tab);
    return () => setAddress(null);
  }, [tab]);

  return (
    <div className="flex w-full min-w-0 flex-1 flex-col">
      <header className="sticky top-0 z-10 flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-surface px-3 py-1.5 sm:px-4">
        <button type="button" onClick={onClose} className="flex min-h-10 pointer-coarse:min-h-11 items-center gap-2 rounded-full px-3 text-[15px] font-medium text-accent transition-colors hover:bg-raised">
          <Icon name="back" />
          <span className="sr-only sm:not-sr-only">Trò chuyện</span>
        </button>
        <nav aria-label="Cài đặt của Claude" className="flex gap-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-current={t.id === tab ? "page" : undefined}
              onClick={() => onTab(t.id)}
              className={`min-h-10 pointer-coarse:min-h-11 rounded-full px-4 text-[15px] transition-colors ${t.id === tab ? "bg-accent/10 font-semibold text-accent" : "text-muted hover:bg-raised hover:text-text"}`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>
      {tab === "quyen" && <Permissions call={call} />}
      {tab === "skill" && <Skills call={call} />}
      {tab === "ket-noi" && connection}
    </div>
  );
}
