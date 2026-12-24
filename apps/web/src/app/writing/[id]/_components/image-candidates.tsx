"use client";

import type { ImageCandidate } from "@seo/shared";
import { useState } from "react";
import { primary } from "../../../_components/ui";

/** Pictures found for one place: look at each, then take one. */
export function ImageCandidates({ candidates, chosen, disabled, onChoose, onUse }: {
  candidates: ImageCandidate[];
  chosen: number;
  disabled: boolean;
  onChoose: (index: number) => void;
  onUse: () => void;
}) {
  const [broken, setBroken] = useState<string[]>([]);
  const shown = candidates[chosen];
  const from = [shown.source, shown.creator].filter(Boolean).join(", ");
  return (
    <div className="flex flex-col gap-2 border-t border-line bg-surface p-2 text-xs">
      {candidates.length > 1 && (
        <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Các ảnh tìm được">
          {candidates.map((image, i) => (
            <button
              key={image.url ?? image.freeImageId}
              type="button"
              aria-pressed={i === chosen}
              aria-label={`Xem ảnh ${i + 1}: ${image.title || image.source}`}
              title={image.title}
              className={`aspect-[4/3] overflow-hidden rounded-md border-2 bg-raised ${i === chosen ? "border-accent" : "border-transparent hover:border-line"}`}
              onClick={() => onChoose(i)}
            >
              {broken.includes(image.previewUrl)
                ? <span className="text-muted">Lỗi</span>
                : <img className="h-full w-full object-cover" src={image.previewUrl} alt="" loading="lazy" onError={() => setBroken((list) => [...list, image.previewUrl])} />}
            </button>
          ))}
        </div>
      )}
      <p className="break-words text-muted">
        {shown.sourceUrl ? <a className="text-accent hover:underline" href={shown.sourceUrl} target="_blank" rel="noopener noreferrer">{from}</a> : from}
        {shown.license && shown.license !== shown.source ? `, ${shown.license}` : ""}
      </p>
      <button type="button" className={`${primary} btn-sm`} disabled={disabled} onClick={onUse}>Dùng ảnh này</button>
    </div>
  );
}
