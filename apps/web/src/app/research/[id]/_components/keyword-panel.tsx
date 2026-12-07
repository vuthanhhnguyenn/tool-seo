"use client"; // status, product group and the AI's reason for one keyword

import { effective, isEdited, type KeywordDto, type ProductGroupDto } from "@seo/shared";
import { keywordRunId, startFromKeyword } from "@/lib/competitor-handoff";
import { button, field } from "../../../_components/ui";
import { DROP, KEYWORD_STATUS, SOURCE } from "../../_components/labels";
import { CompetitorButton } from "./competitor-button";
import type { Send } from "./run-view";
import { SidePanel } from "./side-panel";

const SEEN = { google: "Google", ddg: "DuckDuckGo" };

type Props = { keyword: KeywordDto; groups: ProductGroupDto[]; competitors: { id: number; researchMode: string; focusKeyword: string }[]; send: Send; close: () => void };

export function KeywordPanel({ keyword: k, groups, competitors, send, close }: Props) {
  const edit = (body: unknown) => send(`research/keywords/${k.id}`, "PATCH", body);

  return (
    <SidePanel title={k.text} close={close}>
      <p className="text-muted">
        Nguồn: {SOURCE[k.source]}
        {k.seenIn.length > 0 && ` · có trong gợi ý ${k.seenIn.map((s) => SEEN[s]).join(", ")}`}
      </p>
      <label className="flex flex-col gap-1.5">
        Trạng thái
        <select className={field} value={effective(k.status)} onChange={(e) => edit({ status: e.target.value })}>
          {Object.entries(KEYWORD_STATUS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1.5">
        Nhóm sản phẩm
        <select className={`${field} w-full`} value={effective(k.groupId) ?? ""} onChange={(e) => edit({ groupId: e.target.value ? Number(e.target.value) : null })}>
          <option value="" disabled={k.groupId.ai !== null}>
            Chưa gắn
          </option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </label>
      {effective(k.status) !== "drop" && (
        <section className="flex flex-col gap-1">
          <h3 className="font-semibold">Nghiên cứu đối thủ</h3>
          <CompetitorButton start={() => startFromKeyword(k.text)} existing={keywordRunId(competitors, k.text)} />
          {k.serpState !== "done" && <p className="text-muted">Từ chưa tra Google: có thể tốn điểm tra SERP.</p>}
        </section>
      )}
      <section className="flex flex-col gap-1">
        <h3 className="font-semibold">Lý do</h3>
        <p className="text-muted">
          {k.dropReason && effective(k.status) === "drop" && <b>{DROP[k.dropReason as keyof typeof DROP]}. </b>}
          {k.reason ?? "Chưa có lý do."}
          {k.confidence !== null && ` (độ chắc ${Math.round(k.confidence * 100)}%)`}
        </p>
      </section>
      {(isEdited(k.status) || isEdited(k.groupId) || isEdited(k.clusterId)) && (
        <button type="button" className={`${button} self-start`} onClick={() => edit({ reset: true })}>
          Quay về bản AI
        </button>
      )}
    </SidePanel>
  );
}
