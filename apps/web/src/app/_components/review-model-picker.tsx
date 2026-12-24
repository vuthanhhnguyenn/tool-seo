"use client";

import { AiModelOptionsSchema, type AiModelRef } from "@seo/shared";
import { useAiModels } from "../_utils/use-ai-models";
import { useMyClaude } from "../writing/_components/model-picker";
import { useLoad } from "@/lib/use-load";

const MAX = 8;

/** The models that score the same keywords side by side. None ticked: the admin page decides. */
export function ReviewModelPicker({ disabled = false, onChange }: { disabled?: boolean; onChange?: () => void }) {
  const options = useLoad(AiModelOptionsSchema, "ai-models");
  const [picked, setPicked] = useAiModels("review");
  const mine = Boolean(useMyClaude("competitors"));
  const unpicked = mine ? "Claude Sonnet và Opus của bạn" : "theo cài đặt chung";
  const isPicked = (ref: AiModelRef) => picked.some((p) => p.providerId === ref.providerId && p.model === ref.model);

  function change(next: AiModelRef[]) {
    setPicked(next);
    onChange?.();
  }

  return (
    <details className="relative text-xs">
      <summary className="inline-flex h-9 cursor-pointer select-none items-center rounded-lg border border-line bg-surface px-2.5 font-medium text-text">
        {picked.length > 0 ? `Chấm từ khóa: ${picked.length} model` : `Chấm từ khóa: ${unpicked}`}
      </summary>
      <fieldset
        disabled={disabled}
        className="absolute left-0 z-50 mt-1.5 flex max-h-80 w-72 max-w-[90vw] flex-col gap-2 overflow-y-auto rounded-xl border border-line bg-surface p-3 text-text shadow-lg"
      >
        <legend className="sr-only">Model cùng chấm từ khóa</legend>
        <p className="text-muted">Các model được chọn cùng chấm, rồi tool so kết quả. Nên chọn từ 2 model.</p>
        {options.error && <p role="alert" className="text-danger">{options.error}</p>}
        {options.data?.providers.map((provider) => (
          <div key={provider.id} className="flex flex-col gap-1">
            <p className="font-semibold">{provider.name}</p>
            {provider.models.map((model) => {
              const ref = { providerId: provider.id, model };
              const checked = isPicked(ref);
              return (
                <label key={model} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!checked && picked.length >= MAX}
                    onChange={() =>
                      change(
                        checked
                          ? picked.filter((p) => p.providerId !== provider.id || p.model !== model)
                          : [...picked, ref],
                      )
                    }
                  />
                  <span className="min-w-0 break-all">{model}</span>
                </label>
              );
            })}
          </div>
        ))}
        {picked.length > 0 && (
          <button type="button" className="self-start font-medium text-accent" onClick={() => change([])}>
            {mine ? "Dùng Claude của bạn" : "Dùng cài đặt chung"}
          </button>
        )}
      </fieldset>
    </details>
  );
}
