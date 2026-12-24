"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { ClaudeActionGroupSchema, type ClaudeAction, type ClaudeActionGroup, type ClaudeRisk } from "@seo/shared";
import { errorMessage } from "@/lib/be-client";
import { Spinner } from "../../_components/ui";
import type { OwnerCall } from "../_utils/owner-call";
import { currentLevel, levelsOf, sectionsOf } from "../_utils/permission-levels";
import { Icon, type IconName } from "./icon";
import { Switch } from "./switch";

const GroupsSchema = z.array(ClaudeActionGroupSchema);
const RISKS: { id: ClaudeRisk; label: string; hint: string }[] = [
  { id: "read", label: "Xem", hint: "Chỉ đọc dữ liệu" },
  { id: "write", label: "Tạo và sửa", hint: "Sửa lại được" },
  { id: "paid", label: "Tốn phí", hint: "Dùng AI hoặc nguồn tra cứu tính tiền" },
  { id: "danger", label: "Không hoàn tác", hint: "Luôn hỏi bạn trước khi làm" },
];
const PRESETS: { label: string; hint: string; risks: ClaudeRisk[] }[] = [
  { label: "Chỉ xem", hint: "Claude trả lời câu hỏi về dữ liệu, không thay đổi gì.", risks: ["read"] },
  { label: "Xem và sửa", hint: "Claude xem, tạo và sửa, không làm việc tốn phí hay không hoàn tác được.", risks: ["read", "write"] },
  { label: "Toàn quyền", hint: "Claude làm được mọi chức năng.", risks: ["read", "write", "paid", "danger"] },
];
const ICONS: Record<string, IconName> = {
  overview: "ask",
  research: "analyze",
  competitors: "compare",
  pipelines: "flow",
  articles: "write",
  images: "image",
  batches: "stack",
  catalog: "data",
  knowledge: "book",
  rules: "check",
  skills: "book",
};
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase();
type SetActions = (actions: ClaudeAction[], granted: (action: ClaudeAction) => boolean) => void;

function Group({ group, all, open, onToggle, onSet }: {
  group: ClaudeActionGroup;
  /** Every function of the group: a search shows only some of them, the level is always about all. */
  all: ClaudeAction[];
  open: boolean;
  onToggle: () => void;
  onSet: SetActions;
}) {
  const level = currentLevel(all);
  return (
    <li>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <h3 className="min-w-52 flex-1 text-[15px]">
          <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-10 pointer-coarse:min-h-11 w-full items-center gap-3 text-left">
            <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-raised text-accent"><Icon name={ICONS[group.id] ?? "shield"} /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{group.title}</span>
              <span className="block text-[13px] font-normal text-muted">{!level && "Tùy chỉnh, "}bật {all.filter((a) => a.granted).length} trên {all.length}</span>
            </span>
            <span className={`text-muted transition-transform duration-300 ease-(--ease) ${open ? "rotate-180" : ""}`}><Icon name="down" size={16} /></span>
          </button>
        </h3>
        <div role="group" aria-label={`Mức quyền ${group.title}`} className="segmented max-sm:w-full">
          {levelsOf(all).map((option) => (
            <button key={option.label} type="button" aria-pressed={option.label === level?.label} className="max-sm:flex-1" onClick={() => onSet(all, (a) => option.risks.includes(a.risk))}>
              {option.label}
            </button>
          ))}
        </div>
      </div>
      {open && (
        <div className="flex flex-col gap-4 bg-raised/50 px-4 py-4">
          {RISKS.map((risk) => {
            const actions = group.actions.filter((a) => a.risk === risk.id);
            if (actions.length === 0) return null;
            const on = actions.every((a) => a.granted);
            return (
              <section key={risk.id}>
                <div className="mb-1.5 flex items-center gap-3 px-1">
                  <h4 className="min-w-0 flex-1 text-[13px] font-normal text-muted"><span className="font-semibold text-text">{risk.label}</span> · {risk.hint}</h4>
                  {actions.length > 1 && (
                    <button type="button" className="min-h-8 pointer-coarse:min-h-11 px-1 text-[13px] font-medium text-accent" onClick={() => onSet(actions, () => !on)}>{on ? "Tắt hết" : "Bật hết"}</button>
                  )}
                </div>
                <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
                  {actions.map((action) => (
                    <li key={action.id} className="flex items-center gap-3 px-3.5 py-1">
                      <span className="min-w-0 flex-1 text-[15px]">{action.title}</span>
                      <Switch small on={action.granted} label={action.title} onChange={(granted) => onSet([action], () => granted)} />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </li>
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
  const preset = PRESETS.find((p) => all.every((a) => a.granted === p.risks.includes(a.risk)));
  const toggle = (id: string) =>
    setOpened((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <main className="page-shell flex w-full min-w-0 flex-1 flex-col gap-6 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
      <header>
        <h1 className="text-2xl leading-tight tracking-tight">Quyền của Claude</h1>
        <p className="mt-1 text-sm text-muted">Đang bật {all.filter((a) => a.granted).length} trên {all.length} chức năng. Đổi là có hiệu lực ngay.</p>
      </header>

      <section aria-label="Mức chung" className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border border-line bg-surface p-4">
        <div role="group" aria-label="Mức quyền chung" className="segmented max-sm:w-full">
          {PRESETS.map((p) => (
            <button key={p.label} type="button" aria-pressed={p === preset} className="max-sm:flex-1" onClick={() => setLevel(p.risks)}>{p.label}</button>
          ))}
        </div>
        <p className="min-w-60 flex-1 text-sm text-muted">
          {preset ? `${preset.hint} Chức năng thêm vào tool sau này cũng theo mức này.` : "Bạn đang chọn riêng từng quyền. Bấm một mức để áp dụng cho tất cả."} Việc xóa, duyệt, đưa lên website luôn hỏi bạn từng lần.
        </p>
      </section>

      <input type="search" className="field" aria-label="Tìm quyền" placeholder="Tìm quyền, ví dụ: xóa, dàn ý, ảnh" value={query} onChange={(event) => setQuery(event.target.value)} />
      {error && <p role="alert" className="rounded-xl bg-danger/10 px-4 py-2.5 text-[15px] text-danger">{error}</p>}
      {shown.length === 0 && <p className="text-muted">Không có quyền nào khớp.</p>}
      <div className="grid items-start gap-6 2xl:grid-cols-2">
        {sectionsOf(shown).map((section) => (
          <section key={section.title}>
            <h2 className="mb-2 px-1 text-sm font-semibold text-muted">{section.title}</h2>
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
              {section.groups.map((group) => (
                <Group
                  key={group.id}
                  group={group}
                  all={groups.find((g) => g.id === group.id)?.actions ?? []}
                  open={wanted !== "" || opened.has(group.id)}
                  onToggle={() => toggle(group.id)}
                  onSet={save}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="text-sm text-muted">Khóa API ở trang Quản trị AI không nằm trong danh sách: Claude không đọc và không sửa được.</p>
    </main>
  );
}
