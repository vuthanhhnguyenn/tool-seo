"use client"; // the floating AI form measures the textarea selection and visual viewport

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { button, field, primary } from "../../../_components/ui";
import { ModelPicker } from "../../_components/model-picker";
import { MENU_GAP, isComposing, menuPosition, replacementFor, selectionRects, type SelectionSpan } from "../_utils/selection";
import { DiffView } from "./diff-view";

export type EditAction = "shorter" | "longer" | "simpler" | "natural" | "custom";

const ACTIONS: [Exclude<EditAction, "custom">, string][] = [
  ["shorter", "Ngắn lại"],
  ["longer", "Dài hơn"],
  ["simpler", "Dễ hiểu hơn"],
  ["natural", "Tự nhiên hơn"],
];

/** Streamed text replaces the selection. A completed preview contains the full section. */
export type Preview = { text: string; done: boolean; before?: string };

type Props = {
  selection: string;
  span?: SelectionSpan;
  textarea: RefObject<HTMLTextAreaElement | null>;
  wholeButton: RefObject<HTMLButtonElement | null>;
  instructionInput: RefObject<HTMLInputElement | null>;
  preview: Preview | null;
  before: string;
  busy: boolean;
  pending: boolean;
  editError?: string | null;
  needsSelection: boolean;
  custom: string;
  changeCustom: (text: string) => void;
  ask: (action: EditAction, instruction: string | null) => void;
  accept: () => void;
  discard: () => void;
  retry?: () => void;
  dismissIdle: () => void;
};

export function SelectionMenu({
  selection, span, textarea, wholeButton, instructionInput, preview, before, busy, pending,
  editError, needsSelection, custom, changeCustom, ask, accept, discard, retry, dismissIdle,
}: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const highlight = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const [compositionActive, setCompositionActive] = useState(false);

  useLayoutEffect(() => {
    const input = textarea.current;
    const popup = panel.current;
    const measureBox = mirror.current;
    const overlay = highlight.current;
    if (!input || !popup || !measureBox || !overlay) return;

    const visual = window.visualViewport;
    const place = () => {
      const left = visual?.offsetLeft ?? 0;
      const top = visual?.offsetTop ?? 0;
      const width = visual?.width ?? document.documentElement.clientWidth;
      const height = visual?.height ?? document.documentElement.clientHeight;
      const right = left + width;
      const bottom = top + height;
      const box = input.getBoundingClientRect();
      const bounds = {
        left: Math.max(left, box.left + input.clientLeft),
        top: Math.max(top, box.top + input.clientTop),
        right: Math.min(right, box.left + input.clientLeft + input.clientWidth),
        bottom: Math.min(bottom, box.top + input.clientTop + input.clientHeight),
      };
      const lines = span && span.end <= input.value.length ? selectionRects(input, measureBox, span) : [];
      const visible = lines.filter((line) =>
        line.right >= bounds.left && line.left < bounds.right && line.bottom > bounds.top && line.top < bounds.bottom,
      );
      overlay.replaceChildren(...visible.map((line) => {
        const mark = document.createElement("span");
        const x = Math.max(line.left, bounds.left);
        const y = Math.max(line.top, bounds.top);
        mark.className = "absolute rounded-sm bg-yellow/40";
        mark.style.left = `${x}px`;
        mark.style.top = `${y}px`;
        mark.style.width = `${Math.max(0, Math.min(line.right, bounds.right) - x)}px`;
        mark.style.height = `${Math.min(line.bottom, bounds.bottom) - y}px`;
        return mark;
      }));

      const first = visible[0];
      const last = visible.at(-1);
      const fallback = span ? (lines[0] ?? box) : (wholeButton.current?.getBoundingClientRect() ?? box);
      const anchor = first && last ? {
        left: Math.max(bounds.left, first.left),
        top: Math.max(bounds.top, first.top),
        bottom: Math.min(bounds.bottom, last.bottom),
      } : fallback;
      popup.style.maxWidth = `${Math.max(0, width - MENU_GAP * 2)}px`;
      const roomAbove = anchor.top - top - MENU_GAP * 2;
      const roomBelow = bottom - anchor.bottom - MENU_GAP * 2;
      const room = Math.max(roomAbove, roomBelow);
      // Keep the form reachable even when the selection fills most of the viewport.
      popup.style.maxHeight = `${Math.max(0, Math.min(height - MENU_GAP * 2, Math.max(160, room)))}px`;
      const { left: x, top: y } = menuPosition({ left, top, right, bottom }, anchor, popup.offsetWidth, popup.offsetHeight);
      popup.style.left = `${x}px`;
      popup.style.top = `${y}px`;
      popup.style.visibility = "visible";
    };

    let frame = 0;
    function schedule(event?: Event) {
      if (event?.target === popup) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    }
    place();
    if (!span) instructionInput.current?.focus({ preventScroll: true });
    const observer = new ResizeObserver(() => schedule());
    observer.observe(input);
    observer.observe(popup);
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    visual?.addEventListener("scroll", schedule);
    visual?.addEventListener("resize", schedule);
    document.fonts.addEventListener("loadingdone", schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      visual?.removeEventListener("scroll", schedule);
      visual?.removeEventListener("resize", schedule);
      document.fonts.removeEventListener("loadingdone", schedule);
    };
  }, [instructionInput, span, textarea, wholeButton]);

  useEffect(() => {
    if (pending || preview || editError || needsSelection) return;
    function clickOutside(event: PointerEvent) {
      const node = event.target;
      if (node instanceof Element && node.closest("[data-model-layer]")) return;
      if (node instanceof Node && !panel.current?.contains(node) && node !== textarea.current && node !== wholeButton.current) {
        dismissIdle();
      }
    }
    document.addEventListener("pointerdown", clickOutside, true);
    return () => document.removeEventListener("pointerdown", clickOutside, true);
  }, [dismissIdle, editError, needsSelection, pending, preview, textarea, wholeButton]);

  const cancelButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    // The triggering action becomes disabled during the stream. Keep Esc inside the dialog.
    if (pending && document.activeElement !== instructionInput.current) {
      cancelButton.current?.focus({ preventScroll: true });
    }
  }, [pending, instructionInput]);
  const blocked = busy || pending || needsSelection || compositionActive;
  const delta = preview?.done ? "" : preview?.text;
  const after = preview?.done && span ? replacementFor(before, preview.text, span) : preview?.text;
  if (typeof document === "undefined") return null;

  return createPortal(
    <>
      <div ref={mirror} aria-hidden="true" className="pointer-events-none invisible fixed box-border" />
      <div ref={highlight} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[49]" />
      <div
        ref={panel}
        role="dialog"
        aria-label={span ? "Sửa đoạn đang bôi đen" : "Sửa cả mục"}
        className="invisible fixed z-50 flex w-[28rem] flex-col gap-2 overflow-auto rounded-lg border border-line bg-surface p-3 text-sm shadow-lg"
      >
        <div className="flex items-start justify-between gap-2">
          <span className="font-medium">{span ? `Sửa đoạn đang bôi đen (${selection.length} ký tự)` : "Sửa cả mục"}</span>
          <button ref={cancelButton} type="button" className="link shrink-0" onClick={discard}>{busy || pending ? "Hủy" : "Đóng"}</button>
        </div>
        {editError && <p role="alert" className="text-danger">{editError}</p>}
        {needsSelection && <p>Hãy bôi đen lại đoạn cần sửa. Yêu cầu của bạn vẫn ở bên dưới.</p>}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!blocked && !composing.current && custom.trim()) ask("custom", custom.trim());
          }}
        >
          <input
            ref={instructionInput}
            type="text"
            maxLength={1000}
            aria-label="Yêu cầu riêng cho AI"
            className={`${field} min-w-0 flex-1`}
            placeholder="Nhập yêu cầu cho AI"
            value={custom}
            onChange={(e) => changeCustom(e.target.value)}
            onCompositionStart={() => {
              composing.current = true;
              setCompositionActive(true);
            }}
            onCompositionEnd={() => {
              composing.current = false;
              setCompositionActive(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && isComposing(e.nativeEvent, composing.current)) {
                e.preventDefault();
              }
            }}
          />
          <button type="submit" className={button} disabled={blocked || !custom.trim()}>Gửi</button>
        </form>
        <div className="flex flex-wrap gap-2">
          {ACTIONS.map(([action, label]) => (
            <button key={action} type="button" className={button} disabled={blocked} onClick={() => {
              if (!composing.current) ask(action, null);
            }}>
              {label}
            </button>
          ))}
        </div>
        {!pending && !preview && <ModelPicker mine kind="writing" compact disabled={busy} />}
        {(pending || preview && !preview.done) && (
          <p role={delta ? undefined : "status"} className="wrap-anywhere whitespace-pre-wrap">{delta || "Đang chuẩn bị đề xuất…"}</p>
        )}
        {preview?.done && !pending && (
          <>
            {after == null ? (
              <p role="alert" className="text-danger">Đề xuất đã thay đổi nội dung ngoài vùng chọn.</p>
            ) : (
              <>
                <p className="font-medium">Đề xuất của AI (chưa lưu)</p>
                <DiffView before={span ? selection : before} after={after} changesOnly />
              </>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={primary} disabled={blocked || after == null} onClick={accept}>Nhận</button>
              <button type="button" className={button} onClick={discard}>Bỏ</button>
              {retry && <button type="button" className={button} disabled={blocked} onClick={() => {
                if (!composing.current) retry();
              }}>Tạo lại</button>}
            </div>
          </>
        )}
      </div>
    </>,
    document.body,
  );
}
