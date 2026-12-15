"use client"; // in-page navigation for the draft

import { useRef } from "react";

export type NavId = "head" | "faq" | number;
export type NavItem = { id: NavId; label: string; words?: number; blockers: number; advice: number; indent?: boolean };

type Props = { items: NavItem[]; selected: NavId; select: (id: NavId) => void };

function NavList({ items, selected, onSelect }: { items: NavItem[]; selected: NavId; onSelect: Props["select"] }) {
  return (
    <ul className="reading-toc-list">
      {items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            aria-current={item.id === selected ? "location" : undefined}
            onClick={() => onSelect(item.id)}
            className="reading-toc-item"
            data-indent={item.indent || undefined}
          >
            <span className="min-w-0 flex-1">{item.label}</span>
            {item.blockers > 0 && <span className="reading-block-count" role="img" aria-label={`${item.blockers} lỗi chặn`}>{item.blockers}</span>}
            {item.advice > 0 && <span className="reading-advice-count" role="img" aria-label={`${item.advice} gợi ý`}>{item.advice}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function SectionNav({ items, selected, select }: Props) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const current = items.find((item) => item.id === selected);

  function close() {
    if (disclosure.current) disclosure.current.open = false;
    trigger.current?.focus({ preventScroll: true });
  }

  return (
    <nav aria-label="Mục lục bài viết" className="draft-section-nav reading-toc">
      <div className="reading-toc-wide">
        <p className="reading-toc-label">Mục lục</p>
        <NavList items={items} selected={selected} onSelect={select} />
      </div>
      <details
        ref={disclosure}
        className="reading-toc-compact"
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !event.currentTarget.open) return;
          event.preventDefault();
          close();
        }}
      >
        <summary ref={trigger} className="reading-toc-trigger">
          <span>Mục lục</span>
          {current && <span className="min-w-0 flex-1 truncate text-muted">{current.label}</span>}
          <span aria-hidden="true">⌄</span>
        </summary>
        <NavList items={items} selected={selected} onSelect={(id) => { close(); select(id); }} />
      </details>
    </nav>
  );
}
