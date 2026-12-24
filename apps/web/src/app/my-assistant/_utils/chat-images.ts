"use client";

import { useRef, useState } from "react";
import { CLAUDE_IMAGE_BYTES, CLAUDE_IMAGE_TYPES, CLAUDE_MAX_IMAGES } from "@seo/shared";

/** A picture waiting to be sent, as a data URL. */
export type ChatImage = { id: string; url: string };

/** Sent when there is a picture and no text. */
export const IMAGE_ONLY = "Đọc và phân tích ảnh đính kèm.";

/** The BE wants the base64 part only. */
export const imageData = (images: ChatImage[]) => images.map(({ url }) => url.slice(url.indexOf(",") + 1));

/** Text wins: cells copied from Excel also carry a picture of themselves. */
export function pastedImages(clipboard: Pick<DataTransfer, "files" | "getData"> | null): File[] {
  if (!clipboard || clipboard.getData("text/plain")) return [];
  return [...clipboard.files].filter((file) => file.type.startsWith("image/"));
}

/** Longest side and JPEG quality, tried in turn until the file is small enough. */
const TRIES = [[2000, 0.88], [2000, 0.72], [1600, 0.72], [1200, 0.65]] as const;

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

async function shrink(file: File): Promise<string> {
  const picture = await createImageBitmap(file);
  try {
    const longest = Math.max(picture.width, picture.height);
    if (file.size <= CLAUDE_IMAGE_BYTES && longest <= TRIES[0][0] && CLAUDE_IMAGE_TYPES.some((type) => type === file.type)) return await dataUrl(file);
    const canvas = document.createElement("canvas");
    for (const [side, quality] of TRIES) {
      const scale = Math.min(1, side / longest);
      canvas.width = Math.max(1, Math.round(picture.width * scale));
      canvas.height = Math.max(1, Math.round(picture.height * scale));
      const paint = canvas.getContext("2d")!;
      // JPEG has no transparency: without this a clear background turns black.
      paint.fillStyle = "white";
      paint.fillRect(0, 0, canvas.width, canvas.height);
      paint.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob && blob.size <= CLAUDE_IMAGE_BYTES) return await dataUrl(blob);
    }
    throw new Error("too large");
  } finally {
    picture.close();
  }
}

/** The pictures of one message box: pasted, dropped or picked, made small enough to send. */
export function useChatImages() {
  const [images, setImages] = useState<ChatImage[]>([]);
  const [reading, setReading] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  // Two quick pastes both have to see how many places are left.
  const taken = useRef(0);
  // Pictures keep the order they were pasted in, also when a later one is read faster.
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  async function add(files: File[]) {
    if (files.length === 0) return;
    const room = files.slice(0, CLAUDE_MAX_IMAGES - taken.current);
    taken.current += room.length;
    setProblem(room.length < files.length ? `Mỗi tin nhắn gửi được tối đa ${CLAUDE_MAX_IMAGES} ảnh.` : null);
    setReading((n) => n + 1);
    const mine = Promise.all([queue.current, ...room.map((file) => shrink(file).catch(() => null))]);
    queue.current = mine.then(() => undefined);
    const [, ...read] = await mine;
    const good = read.filter((url): url is string => typeof url === "string");
    if (good.length < read.length) {
      taken.current -= read.length - good.length;
      setProblem("Không đọc được ảnh này. Hãy dùng ảnh PNG, JPG, WebP hoặc GIF.");
    }
    setImages((all) => [...all, ...good.map((url) => ({ id: crypto.randomUUID(), url }))]);
    setReading((n) => n - 1);
  }

  /** Replaces what is attached; empty after sending. */
  function reset(next: ChatImage[] = []) {
    taken.current = next.length;
    setImages(next);
    setProblem(null);
  }

  return { images, reading: reading > 0, problem, add, reset, remove: (id: string) => reset(images.filter((image) => image.id !== id)) };
}
export type ChatImages = ReturnType<typeof useChatImages>;
