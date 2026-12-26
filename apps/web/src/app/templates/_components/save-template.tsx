"use client"; // the saving part shared by the two forms

import { useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { anything, jsonBody } from "@/lib/use-load";
import { button, primary, Problem } from "../../_components/ui";

export function useSaveTemplate(kind: "frames" | "sheets", onDone: () => void) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(body: object) {
    setSaving(true);
    setError(null);
    try {
      await callBe(anything, `writing/templates/${kind}`, jsonBody("POST", body));
      onDone();
    } catch (cause) {
      setError(errorMessage(cause));
      setSaving(false);
    }
  }
  return { saving, error, save };
}

export function SaveButtons({ saving, error, disabled = false, onClose }: { saving: boolean; error: string | null; disabled?: boolean; onClose: () => void }) {
  return (
    <>
      {error && <Problem message={error} />}
      <div className="flex gap-2">
        <button type="submit" className={primary} disabled={saving || disabled}>{saving ? "Đang lưu…" : "Lưu"}</button>
        <button type="button" className={button} disabled={saving} onClick={onClose}>Hủy</button>
      </div>
    </>
  );
}
