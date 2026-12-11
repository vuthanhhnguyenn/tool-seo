"use client"; // confirms the focus word and secondary words before leaving for competitors or the writing form

import { effective, type Intent, type RunDetailDto } from "@seo/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorMessage } from "@/lib/be-client";
import { competitorLink, startFromKeywords } from "@/lib/competitor-handoff";
import { button, primary } from "../../../_components/ui";
import { MAX_SECONDARY, planPick, writingQuery, type RunRef } from "../_utils/pick-plan";
import { SidePanel } from "./side-panel";

type Props = {
  detail: RunDetailDto;
  pickedIds: number[];
  competitors: RunRef[];
  /** False while the runs list is still loading: an existing run could not be spotted yet. */
  competitorsReady: boolean;
  mode: "competitor" | "writing";
  onClose: () => void;
  onRemove: (id: number) => void;
  onDone: () => void;
};

/** One intent shared by every cluster of the picked words, else none (the form keeps its own default). */
function sharedIntent(detail: RunDetailDto, ids: number[]): Intent | null {
  const clusterIds = new Set(detail.keywords.filter((k) => ids.includes(k.id)).flatMap((k) => effective(k.clusterId) ?? []));
  const intents = new Set(detail.clusters.filter((c) => clusterIds.has(c.id)).flatMap((c) => effective(c.intent) ?? []));
  return intents.size === 1 ? [...intents][0] : null;
}

export function PickDialog({ detail, pickedIds, competitors, competitorsReady, mode, onClose, onRemove, onDone }: Props) {
  const router = useRouter();
  const [chosenFocus, setChosenFocus] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const plan = planPick(detail, pickedIds, chosenFocus, competitors);
  const focus = plan.usable.find((k) => k.id === plan.focusId);
  const existing = plan.warnings.find((w) => w.kind === "has_run");
  const blocked = !focus || plan.secondary.length > MAX_SECONDARY || (mode === "competitor" && !competitorsReady);

  async function go() {
    if (!focus) return;
    const secondary = plan.secondary.map((k) => k.text);
    if (mode === "writing") {
      router.push(`/writing${writingQuery({ focus: focus.text, secondary, groupId: detail.run.groupId, intent: sharedIntent(detail, plan.usable.map((k) => k.id)) })}`);
      onDone();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { runId, jobId } = await startFromKeywords(focus.text, secondary);
      onDone();
      router.push(competitorLink(runId, jobId));
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  return (
    <SidePanel title={mode === "writing" ? "Viết bài với các từ đã chọn" : "Nghiên cứu đối thủ với các từ đã chọn"} close={onClose}>
      <p className="text-muted">Chọn từ chính của bài. Các từ còn lại là từ phụ; bỏ từ nào không muốn dùng.</p>
      {plan.dropped.length > 0 && (
        <p role="status" className="text-orange">
          Đã bỏ {plan.dropped.length} từ bị loại khỏi lựa chọn.
        </p>
      )}
      {plan.usable.length === 0 ? (
        <p className="text-muted">Chưa có từ nào dùng được.</p>
      ) : (
        <ul className="flex flex-col gap-1" aria-label="Các từ đã chọn">
          {plan.usable.map((k) => (
            <li key={k.id} className="flex items-center gap-2">
              <label className="flex min-w-0 flex-1 items-center gap-2">
                <input type="radio" name="focus" checked={k.id === plan.focusId} onChange={() => setChosenFocus(k.id)} />
                <span className="min-w-0 break-words">{k.text}</span>
                {k.id === plan.focusId && <span className="badge">Từ chính</span>}
              </label>
              <button type="button" className={button} onClick={() => onRemove(k.id)} aria-label={`Gỡ ${k.text}`}>
                Gỡ
              </button>
            </li>
          ))}
        </ul>
      )}
      {plan.warnings.length > 0 && (
        <ul className="flex flex-col gap-1 text-orange" aria-label="Lưu ý">
          {plan.warnings.map((w) => (
            <li key={w.kind}>
              {w.message}{" "}
              {w.runId && (
                <Link href={competitorLink(w.runId)} className="underline">
                  Mở lượt đó
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <div className="mt-auto flex flex-wrap gap-2">
        {mode === "competitor" && existing?.runId ? (
          <Link href={competitorLink(existing.runId)} className={primary}>
            Mở lượt đã có
          </Link>
        ) : (
          <button type="button" className={primary} disabled={blocked || busy} onClick={go}>
            {busy && <span className="spinner" aria-hidden="true" />}
            {mode === "writing" ? "Sang form viết bài" : busy ? "Đang tạo..." : "Tạo nghiên cứu đối thủ"}
          </button>
        )}
        <button type="button" className={button} onClick={onClose}>
          Hủy
        </button>
      </div>
    </SidePanel>
  );
}
