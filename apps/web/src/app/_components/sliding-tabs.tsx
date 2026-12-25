"use client"; // a segmented control whose thumb slides to the chosen tab

import type { CSSProperties, ReactNode } from "react";

export type SlidingTab<T extends string> = { id: T; label: string; badge?: ReactNode; badgeLabel?: string };

type Props<T extends string> = {
  tabs: SlidingTab<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  /** "tabs" shows one panel at a time; "links" moves along one page. */
  as?: "tabs" | "links";
  className?: string;
};

export function SlidingTabs<T extends string>({ tabs, value, onChange, label, as = "tabs", className = "" }: Props<T>) {
  const at = Math.max(0, tabs.findIndex((tab) => tab.id === value));
  const move = (step: number, from: HTMLElement) => {
    const next = (at + step + tabs.length) % tabs.length;
    onChange(tabs[next].id);
    (from.parentElement?.querySelectorAll("button")[next] as HTMLElement | undefined)?.focus();
  };
  const isTabs = as === "tabs";
  return (
    <div
      role={isTabs ? "tablist" : "group"}
      aria-label={label}
      className={`sliding-tabs ${className}`}
      style={{ "--tabs": tabs.length, "--at": at } as CSSProperties}
      onKeyDown={(event) => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        event.preventDefault();
        move(event.key === "ArrowRight" ? 1 : -1, event.target as HTMLElement);
      }}
    >
      <span className="sliding-thumb" aria-hidden="true" />
      {tabs.map((tab) => {
        const chosen = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            {...(isTabs ? { role: "tab", "aria-selected": chosen, tabIndex: chosen ? 0 : -1 } : { "aria-current": chosen ? ("location" as const) : undefined })}
            data-chosen={chosen || undefined}
            onClick={() => onChange(tab.id)}
          >
            <span className="truncate">{tab.label}</span>
            {tab.badge !== undefined && <span className="sliding-badge" aria-label={tab.badgeLabel}>{tab.badge}</span>}
          </button>
        );
      })}
    </div>
  );
}
