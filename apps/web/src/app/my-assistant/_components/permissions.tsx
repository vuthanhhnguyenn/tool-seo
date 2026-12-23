"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { ClaudeActionGroupSchema, type ClaudeAction, type ClaudeActionGroup, type ClaudeRisk } from "@seo/shared";
import { errorMessage } from "@/lib/be-client";
import { Spinner } from "../../_components/ui";
import type { OwnerCall } from "../_utils/owner-call";
import { Icon } from "./icon";
import { Switch } from "./switch";

const GroupsSchema = z.array(ClaudeActionGroupSchema);
const RISKS: { id: ClaudeRisk; label: string; hint: string }[] = [
  { id: "read", label: "Xem", hint: "Chỉ đọc dữ liệu, không thay đổi gì" },
  { id: "write", label: "Tạo và sửa", hint: "Thay đổi dữ liệu trong tool, sửa lại được" },
  { id: "paid", label: "Tốn phí", hint: "Gọi AI hoặc nguồn tra cứu tính tiền theo khóa API của công ty" },
  { id: "danger", label: "Không hoàn tác", hint: "Xóa, duyệt, đưa lên website. Claude luôn hỏi bạn trong cuộc trò chuyện trước khi làm" },
];
const PRESETS: { label: string; hint: string; risks: ClaudeRisk[] }[] = [
  { label: "Chỉ xem", hint: "Trả lời câu hỏi về dữ liệu", risks: ["read"] },
  { label: "Làm việc hằng ngày", hint: "Xem, tạo và sửa, không tốn phí", risks: ["read", "write"] },
  { label: "Toàn quyền", hint: "Làm được mọi chức năng", risks: ["read", "write", "paid", "danger"] },
];
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase();

/** Turns every function of one kind in one group on or off. */
function RiskChip({ risk, actions, onSet }: { risk: (typeof RISKS)[number]; actions: ClaudeAction[]; onSet: (on: boolean) => void }) {
  const on = actions.filter((a) => a.granted).length;
  const all = on === actions.length;
  return (
    <button
      type="button"
      aria-pressed={all ? "true" : on > 0 ? "mixed" : "false"}
      title={risk.hint}
      onClick={() => onSet(!all)}
      className={`flex min-h-9 pointer-coarse:min-h-11 items-center gap-2 rounded-full border px-3.5 text-sm transition-colors ${all ? "border-accent bg-accent/10 font-medium text-accent" : on > 0 ? "border-accent/50 text-text" : "border-line text-muted hover:border-accent"}`}
    >
      {all && <Icon name="check" size={14} />}
      {risk.label}
      <span className="tabular-nums">{on}/{actions.length}</span>
    </button>
  );
}

function Group({ group, open, onToggle, onSet }: {
  group: ClaudeActionGroup;
  open: boolean;
  onToggle: () => void;
  onSet: (ids: ClaudeAction[], on: boolean) => void;
}) {
  return (
    <section className="rounded-2xl border border-line bg-surface">
      <div className="flex flex-col gap-2.5 p-4">
        <h2 className="text-base">
          <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-9 pointer-coarse:min-h-11 w-full items-center gap-2 text-left">
            <span className="flex-1">{group.title}</span>
            <span className="text-sm font-normal text-muted">{open ? "Thu gọn" : "Từng quyền"}</span>
            <span className={`text-muted transition-transform ${open ? "rotate-180" : ""}`}><Icon name="down" size={16} /></span>
          </button>
        </h2>
        <div className="flex flex-wrap gap-2">
          {RISKS.map((risk) => {
            const actions = group.actions.filter((a) => a.risk === risk.id);
            return actions.length > 0 && <RiskChip key={risk.id} risk={risk} actions={actions} onSet={(on) => onSet(actions, on)} />;
          })}
        </div>
      </div>
      {open && (
        <ul className="divide-y divide-line border-t border-line">
          {group.actions.map((action) => (
            <li key={action.id} className="flex items-center gap-3 px-4 py-1.5">
              <span className="min-w-0 flex-1 text-[15px]">
                {action.title}
                {action.risk !== "read" && <span className={`ml-2 text-[13px] ${action.risk === "danger" ? "text-danger" : "text-muted"}`}>{RISKS.find((r) => r.id === action.risk)?.label}</span>}
              </span>
              <Switch small on={action.granted} label={action.title} onChange={(on) => onSet([action], on)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Permissions({ call }: { call: OwnerCall }) {
  const [groups, setGroups] = useState<ClaudeActionGroup[] | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    call(GroupsSchema, "permissions").then(setGroups, (cause) => setError(errorMessage(cause)));
  }, [call]);

  async function save(actions: ClaudeAction[], granted: (action: ClaudeAction) => boolean) {
    const grants = Object.fromEntries(actions.filter((a) => a.granted !== granted(a)).map((a) => [a.id, granted(a)]));
    if (Object.keys(grants).length === 0) return;
    const show = (values: Record<string, boolean>) =>
      setGroups((now) => now && now.map((g) => ({ ...g, actions: g.actions.map((a) => ({ ...a, granted: values[a.id] ?? a.granted })) })));
    setError(null);
    show(grants);
    try {
      // The answer is not shown: another switch may have moved meanwhile.
      await call(GroupsSchema, "permissions", "PUT", { grants });
    } catch (cause) {
      show(Object.fromEntries(Object.entries(grants).map(([id, on]) => [id, !on])));
      setError(`Chưa lưu được: ${errorMessage(cause)}`);
    }
  }

  async function setLevel(risks: ClaudeRisk[]) {
    const before = groups;
    setError(null);
    setGroups((now) => now && now.map((g) => ({ ...g, actions: g.actions.map((a) => ({ ...a, granted: risks.includes(a.risk) })) })));
    try {
      await call(GroupsSchema, "permissions", "PUT", { risks });
    } catch (cause) {
      setGroups(before);
      setError(`Chưa lưu được: ${errorMessage(cause)}`);
    }
  }

  if (!groups) return <main className="grid flex-1 place-items-center p-6">{error ? <p role="alert" className="text-danger">{error}</p> : <Spinner label="Đang tải quyền" />}</main>;

  const all = groups.flatMap((g) => g.actions);
  const wanted = plain(query.trim());
  const shown = wanted ? groups.map((g) => ({ ...g, actions: g.actions.filter((a) => plain(`${g.title} ${a.title}`).includes(wanted)) })).filter((g) => g.actions.length > 0) : groups;

  return (
    <main className="page-shell flex w-full min-w-0 flex-1 flex-col gap-5 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
      <header>
        <h1 className="text-2xl leading-tight tracking-tight">Quyền của Claude</h1>
        <p className="mt-1 text-sm text-muted">Claude chỉ dùng được chức năng bạn bật. Đang bật {all.filter((a) => a.granted).length} trên {all.length}, đổi là có hiệu lực ngay.</p>
      </header>

      <div className="grid gap-2.5 sm:grid-cols-3">
        {PRESETS.map((preset) => {
          const current = all.every((a) => a.granted === preset.risks.includes(a.risk));
          return (
            <button
              key={preset.label}
              type="button"
              aria-pressed={current}
              onClick={() => setLevel(preset.risks)}
              className={`rounded-2xl border bg-surface p-4 text-left transition-colors hover:border-accent ${current ? "border-accent" : "border-line"}`}
            >
              <span className="flex items-center gap-2 font-semibold">{preset.label}{current && <span className="text-accent"><Icon name="check" size={16} /></span>}</span>
              <span className="block text-sm text-muted">{preset.hint}</span>
            </button>
          );
        })}
      </div>
      <p className="-mt-2 text-sm text-muted">Chọn một mức ở trên thì chức năng thêm vào tool sau này cũng tự theo mức đó. Việc xóa, duyệt và đưa lên website vẫn phải được bạn đồng ý từng lần.</p>

      <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-[auto_1fr]">
        {RISKS.map((risk) => (
          <div key={risk.id} className="contents">
            <dt className="font-medium">{risk.label}</dt>
            <dd className="mb-1.5 text-muted sm:mb-0">{risk.hint}.</dd>
          </div>
        ))}
      </dl>

      <input type="search" className="field" aria-label="Tìm quyền" placeholder="Tìm quyền, ví dụ: xóa, dàn ý, ảnh" value={query} onChange={(event) => setQuery(event.target.value)} />
      {error && <p role="alert" className="rounded-xl bg-danger/10 px-4 py-2.5 text-[15px] text-danger">{error}</p>}
      {shown.length === 0 && <p className="text-muted">Không có quyền nào khớp.</p>}
      <div className="grid items-start gap-3 xl:grid-cols-2">
        {shown.map((group) => (
          <Group
            key={group.id}
            group={group}
            open={wanted !== "" || opened.has(group.id)}
            onToggle={() =>
              setOpened((now) => {
                const next = new Set(now);
                if (!next.delete(group.id)) next.add(group.id);
                return next;
              })
            }
            onSet={(actions, on) => save(actions, () => on)}
          />
        ))}
      </div>
      <p className="text-sm text-muted">Khóa API ở trang Quản trị AI không nằm trong danh sách: Claude không đọc và không sửa được.</p>
    </main>
  );
}
