"use client"; // controlled inputs for the tone and shape of one article

import type { WritingStyle } from "@seo/shared";
import { useState } from "react";
import { field } from "../../_components/ui";

export const TONES: Record<WritingStyle["tone"], string> = {
  tu_van: "Tư vấn",
  chuyen_gia: "Chuyên gia",
  than_thien: "Thân thiện",
  thuyet_phuc: "Thuyết phục",
};

export function ToneField({ value, onChange }: { value: WritingStyle["tone"]; onChange: (tone: WritingStyle["tone"]) => void }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium">Giọng văn</span>
      <select className={field} value={value} onChange={(e) => onChange(e.target.value as WritingStyle["tone"])}>
        {Object.entries(TONES).map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

const LENGTHS = [800, 1200, 1800];

export function StyleFields({ value, onChange, showTone = true }: { value: WritingStyle; onChange: (next: WritingStyle) => void; showTone?: boolean }) {
  const [forceCustom, setForceCustom] = useState(false);
  const custom = forceCustom || !LENGTHS.includes(value.targetWords);
  const set = (patch: Partial<WritingStyle>) => onChange({ ...value, ...patch });
  const thin = value.h2Count !== null && value.targetWords / value.h2Count < 120;

  return (
    <fieldset className="grid gap-3 md:col-span-2 md:grid-cols-2">
      <legend className="mb-2 text-sm font-semibold">{showTone ? "Giọng văn và khung bài" : "Khung bài"}</legend>

      {showTone && <ToneField value={value.tone} onChange={(tone) => set({ tone })} />}

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Tả thêm về giọng (không bắt buộc)</span>
        <textarea
          rows={2}
          maxLength={300}
          className={field}
          value={value.toneNote}
          placeholder="Ví dụ: nói như đang hướng dẫn nhân viên kho mới"
          onChange={(e) => set({ toneNote: e.target.value })}
        />
        <span className="text-muted">Yêu cầu trái quy tắc sẽ bị bỏ qua.</span>
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Số mục H2</span>
        <select className={field} value={value.h2Count ?? ""} onChange={(e) => set({ h2Count: e.target.value ? Number(e.target.value) : null })}>
          <option value="">Để AI quyết</option>
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <option key={n} value={n}>
              {n} mục
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Độ dài bài</span>
        <select
          className={field}
          value={custom ? "custom" : value.targetWords}
          onChange={(e) => {
            setForceCustom(e.target.value === "custom");
            if (e.target.value !== "custom") set({ targetWords: Number(e.target.value) });
          }}
        >
          {LENGTHS.map((n) => (
            <option key={n} value={n}>
              Khoảng {n} từ
            </option>
          ))}
          <option value="custom">Tự nhập</option>
        </select>
        {custom && (
          <input
            type="number"
            min={500}
            max={3000}
            step={100}
            aria-label="Số từ (500 đến 3000)"
            className={field}
            value={value.targetWords || ""}
            onChange={(e) => set({ targetWords: Number(e.target.value) })}
          />
        )}
      </label>

      <label className="flex items-center gap-2 text-sm md:col-span-2">
        <input type="checkbox" checked={value.allowH3} onChange={(e) => set({ allowH3: e.target.checked })} />
        <span>Cho phép mục con H3</span>
      </label>

      {thin && (
        <p role="status" className="text-sm text-orange md:col-span-2">
          Mỗi mục H2 chỉ được dưới 120 từ. Giảm số mục hoặc tăng độ dài bài.
        </p>
      )}
    </fieldset>
  );
}
