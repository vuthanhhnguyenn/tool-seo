"use client";

import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { ClaudeSkillFileSchema, ClaudeSkillSaveSchema, ClaudeSkillSchema, parseSkillHeader, SKILL_FILE, type ClaudeSkill, type ClaudeSkillFile } from "@seo/shared";
import { errorMessage } from "@/lib/be-client";
import { anything } from "@/lib/use-load";
import { Spinner } from "../../_components/ui";
import type { OwnerCall } from "../_utils/owner-call";
import { Icon } from "./icon";
import { MarkdownView } from "./markdown-view";
import { Switch } from "./switch";

const SkillsSchema = z.array(ClaudeSkillSchema);
const NEW_SKILL = `---
name: ten-skill
description: Skill này làm gì và khi nào Claude phải dùng. Ghi cả những câu bạn hay nói khi cần việc này.
---

# Tên skill

## Khi nào dùng

## Các bước

1. Bước một
2. Bước hai

## Kiểm tra trước khi xong
`;
type Draft = { name: string | null; files: ClaudeSkillFile[]; enabled: boolean };

const withoutHeader = (text: string) => text.replace(/^---[\s\S]*?\n---[ \t]*\r?\n/, "");

function Editor({ skill, draft, onDraft, onClose, call, onSaved }: {
  skill: ClaudeSkill | null;
  draft: Draft;
  onDraft: (draft: Draft) => void;
  onClose: () => void;
  call: OwnerCall;
  onSaved: () => Promise<void>;
}) {
  const [path, setPath] = useState(SKILL_FILE);
  const [preview, setPreview] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const upload = useRef<HTMLInputElement>(null);
  const file = draft.files.find((f) => f.path === path) ?? draft.files[0];
  const changed = !skill || JSON.stringify(skill.files) !== JSON.stringify(draft.files);
  const setFiles = (files: ClaudeSkillFile[]) => onDraft({ ...draft, files });
  const put = (added: ClaudeSkillFile[]) => setFiles([...draft.files.filter((f) => !added.some((a) => a.path === f.path)), ...added]);

  async function act(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    act(async () => {
      const checked = ClaudeSkillSaveSchema.safeParse({ files: draft.files, enabled: draft.enabled });
      if (!checked.success) throw new Error(checked.error.issues[0].message);
      const name = parseSkillHeader(draft.files.find((f) => f.path === SKILL_FILE)?.content ?? "")?.name ?? "";
      if (skill && name !== skill.name) throw new Error(`Giữ nguyên name: ${skill.name}. Muốn tên khác thì tạo skill mới.`);
      await call(ClaudeSkillSchema, `skills/${name}`, "PUT", checked.data);
      await onSaved();
    });
  const remove = () =>
    act(async () => {
      await call(anything, `skills/${skill?.name}`, "DELETE");
      await onSaved();
    });

  function addDocument() {
    const next = { path: `references/${(adding ?? "").trim().replace(/\.md$/, "")}.md`, content: "" };
    if (!ClaudeSkillFileSchema.safeParse(next).success) return setError("Tên tài liệu chỉ gồm chữ không dấu, số, gạch ngang, ví dụ: cach-viet-title");
    if (draft.files.some((f) => f.path === next.path)) return setError("Đã có tài liệu tên này");
    setError(null);
    put([next]);
    setPath(next.path);
    setAdding(null);
  }

  async function readUpload(list: FileList | null) {
    const read = await Promise.all([...(list ?? [])].map(async (f) => ({ path: f.name === SKILL_FILE ? SKILL_FILE : `references/${f.name}`, content: await f.text() })));
    const bad = read.find((f) => !ClaudeSkillFileSchema.safeParse(f).success);
    if (bad) return setError(`Không nhận ${bad.path.replace("references/", "")}: chỉ nhận .md, .txt, .json, .csv, tên không dấu, tối đa 60.000 ký tự`);
    setError(null);
    put(read);
    if (read[0]) setPath(read[0].path);
  }

  return (
    <main className="page-shell flex w-full min-w-0 flex-1 flex-col gap-5 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
      <header className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onClose} aria-label="Về danh sách skill" className="grid size-10 pointer-coarse:size-11 place-items-center rounded-full text-muted hover:bg-raised"><Icon name="back" /></button>
        <h1 className="min-w-0 flex-1 basis-52 text-xl">{skill?.name ?? "Skill mới"}</h1>
        <button type="button" className="btn" aria-pressed={preview} onClick={() => setPreview(!preview)}>{preview ? "Sửa" : "Xem trước"}</button>
        <button type="button" className="btn btn-primary" disabled={busy || !changed} onClick={save}>{busy ? <Spinner label="Đang lưu" /> : "Lưu"}</button>
      </header>
      {error && <p role="alert" className="rounded-xl bg-danger/10 px-4 py-2.5 text-[15px] text-danger">{error}</p>}

      <div className="grid flex-1 gap-4 md:grid-cols-[230px_1fr]">
        <aside className="flex flex-col gap-1" aria-label="Các tài liệu">
          <ul className="flex flex-col gap-0.5">
            {draft.files.map((f) => (
              <li key={f.path} className={`flex items-center rounded-xl ${f.path === file.path ? "bg-accent/10" : "hover:bg-raised"}`}>
                <button type="button" aria-current={f.path === file.path ? "true" : undefined} onClick={() => setPath(f.path)} className="min-h-10 pointer-coarse:min-h-11 min-w-0 flex-1 truncate px-3 text-left text-[15px]">
                  {f.path === SKILL_FILE ? "Hướng dẫn chính" : f.path.replace(/^references\//, "")}
                </button>
                {f.path !== SKILL_FILE && (
                  <button type="button" aria-label={`Bỏ tài liệu ${f.path}`} onClick={() => setFiles(draft.files.filter((x) => x.path !== f.path))} className="grid size-9 pointer-coarse:size-11 place-items-center rounded-full text-muted hover:text-danger"><Icon name="close" size={14} /></button>
                )}
              </li>
            ))}
          </ul>
          {adding === null ? (
            <button type="button" onClick={() => setAdding("")} className="flex min-h-10 pointer-coarse:min-h-11 items-center gap-2 rounded-xl px-3 text-[15px] font-medium text-accent hover:bg-raised"><Icon name="plus" size={16} />Thêm tài liệu</button>
          ) : (
            <form
              className="flex gap-1.5"
              onSubmit={(event) => {
                event.preventDefault();
                addDocument();
              }}
            >
              <input autoFocus className="field min-w-0 flex-1" aria-label="Tên tài liệu" placeholder="cach-viet-title" value={adding} onChange={(event) => setAdding(event.target.value)} />
              <button type="submit" className="btn">Thêm</button>
            </form>
          )}
          <button type="button" onClick={() => upload.current?.click()} className="flex min-h-10 pointer-coarse:min-h-11 items-center gap-2 rounded-xl px-3 text-[15px] font-medium text-accent hover:bg-raised"><Icon name="send" size={16} />Tải file từ máy</button>
          <input
            ref={upload}
            type="file"
            multiple
            accept=".md,.txt,.json,.csv"
            className="hidden"
            aria-label="Chọn file tài liệu"
            onChange={(event) => {
              void readUpload(event.target.files);
              event.target.value = "";
            }}
          />
        </aside>
        {preview ? (
          <article className="min-w-0 rounded-2xl border border-line bg-surface p-5"><MarkdownView text={withoutHeader(file.content)} /></article>
        ) : (
          <textarea
            aria-label={`Nội dung ${file.path}`}
            spellCheck={false}
            className="field min-h-[55dvh] w-full resize-y rounded-2xl p-4 font-mono text-[14px] leading-relaxed"
            value={file.content}
            onChange={(event) => setFiles(draft.files.map((f) => (f.path === file.path ? { ...f, content: event.target.value } : f)))}
          />
        )}
      </div>

      {skill && (!skill.builtin || skill.edited) && (
        <footer className="flex flex-wrap items-center gap-2 text-[15px]">
          {confirming ? (
            <>
              <span>{skill.builtin ? "Bỏ mọi chỗ đã sửa trong skill này?" : "Xóa hẳn skill này?"}</span>
              <button type="button" className="btn" onClick={() => setConfirming(false)}>Giữ lại</button>
              <button type="button" className="btn text-danger" disabled={busy} onClick={remove}>{skill.builtin ? "Về bản gốc" : "Xóa"}</button>
            </>
          ) : (
            <button type="button" className="btn" onClick={() => setConfirming(true)}>{skill.builtin ? "Về bản gốc" : "Xóa skill"}</button>
          )}
        </footer>
      )}
    </main>
  );
}

export function Skills({ call }: { call: OwnerCall }) {
  const [skills, setSkills] = useState<ClaudeSkill[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    call(SkillsSchema, "skills").then(setSkills, (cause) => setError(errorMessage(cause)));
  }, [call]);

  async function toggle(name: string, enabled: boolean) {
    const show = (on: boolean) => setSkills((now) => now && now.map((s) => (s.name === name ? { ...s, enabled: on } : s)));
    setError(null);
    show(enabled);
    try {
      await call(ClaudeSkillSchema, `skills/${name}/enabled`, "PUT", { enabled });
    } catch (cause) {
      show(!enabled);
      setError(`Chưa lưu được: ${errorMessage(cause)}`);
    }
  }

  if (!skills) return <main className="grid flex-1 place-items-center p-6">{error ? <p role="alert" className="text-danger">{error}</p> : <Spinner label="Đang tải skill" />}</main>;
  if (draft)
    return (
      <Editor
        skill={skills.find((s) => s.name === draft.name) ?? null}
        draft={draft}
        onDraft={setDraft}
        onClose={() => setDraft(null)}
        call={call}
        onSaved={async () => {
          setSkills(await call(SkillsSchema, "skills"));
          setDraft(null);
        }}
      />
    );

  return (
    <main className="page-shell flex w-full min-w-0 flex-1 flex-col gap-5 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <h1 className="text-2xl leading-tight tracking-tight">Skill của Claude</h1>
          <p className="mt-1 text-sm text-muted">Mỗi skill là một bộ hướng dẫn kèm tài liệu. Claude tự mở skill khi việc bạn nhờ khớp với mô tả của nó.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setDraft({ name: null, enabled: true, files: [{ path: SKILL_FILE, content: NEW_SKILL }] })}>Tạo skill</button>
      </header>
      {error && <p role="alert" className="rounded-xl bg-danger/10 px-4 py-2.5 text-[15px] text-danger">{error}</p>}
      {skills.length === 0 && <p className="text-muted">Chưa có skill nào.</p>}
      <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
        {skills.map((skill) => (
          <li key={skill.name} className="flex items-start gap-3 rounded-2xl border border-line bg-surface p-4">
            <button type="button" className="group min-w-0 flex-1 text-left" onClick={() => setDraft({ name: skill.name, enabled: skill.enabled, files: skill.files })}>
              <span className="block font-semibold group-hover:text-accent">{skill.name}</span>
              <span className="mt-0.5 line-clamp-3 text-[15px] text-muted">{skill.description}</span>
              <span className="mt-1.5 block text-[13px] text-muted">
                {skill.files.length > 1 ? `${skill.files.length - 1} tài liệu kèm theo` : "Không kèm tài liệu"}
                {skill.edited ? ", bạn đã sửa" : skill.builtin ? ", có sẵn" : ", bạn thêm"}
              </span>
            </button>
            <Switch small on={skill.enabled} label={`Dùng skill ${skill.name}`} onChange={(on) => toggle(skill.name, on)} />
          </li>
        ))}
      </ul>
    </main>
  );
}
