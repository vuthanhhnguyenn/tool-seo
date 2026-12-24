"use client";

import { useEffect, useRef, useState } from "react";
import { CLAUDE_IMAGE_TYPES } from "@seo/shared";
import { Modal } from "../../_components/modal";
import type { ChatImages } from "../_utils/chat-images";
import { ownerHeaders } from "../_utils/owner-call";
import { Icon } from "./icon";

/** Opens the file picker; on a phone also the photo library and the camera. */
export function AddImages({ chat, disabled, className }: { chat: ChatImages; disabled?: boolean; className: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" disabled={disabled} aria-label="Thêm ảnh" title="Thêm ảnh, hoặc dán bằng Ctrl + V" onClick={() => input.current?.click()} className={className}>
        <Icon name="image" />
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={CLAUDE_IMAGE_TYPES.join(",")}
        onChange={(event) => {
          void chat.add([...(event.target.files ?? [])]);
          // The same file can be picked again after it was removed.
          event.target.value = "";
        }}
      />
    </>
  );
}

/** The pictures waiting in the message box. */
export function ImageTray({ chat }: { chat: ChatImages }) {
  return (
    <>
      {chat.problem && <p role="alert" className="px-2 pt-1 text-sm text-danger">{chat.problem}</p>}
      {(chat.images.length > 0 || chat.reading) && (
        <ul aria-label="Ảnh gửi kèm" className="flex flex-wrap gap-2 px-2 py-1.5">
          {chat.images.map((image, i) => (
            <li key={image.id} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image.url} alt={`Ảnh ${i + 1}`} className="size-16 rounded-xl border border-line object-cover" />
              <button type="button" aria-label={`Bỏ ảnh ${i + 1}`} title="Bỏ ảnh" onClick={() => chat.remove(image.id)} className="absolute -right-1.5 -top-1.5 grid size-6 pointer-coarse:size-8 place-items-center rounded-full bg-text text-surface">
                <Icon name="close" size={13} />
              </button>
            </li>
          ))}
          {chat.reading && <li role="status" aria-label="Đang đọc ảnh" className="skeleton size-16 rounded-xl" />}
        </ul>
      )}
    </>
  );
}

/** Pictures of a question already sent; a click shows them full size. */
export function ImageRow({ urls }: { urls: (string | null)[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="ml-auto flex max-w-[85%] flex-wrap justify-end gap-2">
      {urls.map((url, i) =>
        url ? (
          <button key={i} type="button" aria-label={`Phóng to ảnh ${i + 1}`} onClick={() => setOpen(url)} className="cursor-zoom-in">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={`Ảnh ${i + 1} gửi kèm`} className="h-32 max-w-60 rounded-2xl border border-line object-cover" />
          </button>
        ) : (
          <span key={i} className="skeleton h-32 w-40 rounded-2xl" />
        ),
      )}
      {open && (
        <Modal title="Ảnh gửi kèm" wide onClose={() => setOpen(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={open} alt="Ảnh gửi kèm" className="mt-4 max-h-[75dvh] w-full rounded-xl object-contain" />
        </Modal>
      )}
    </div>
  );
}

/** The files need the owner's password, so a plain image address does not work. */
export function SentImages({ ids, password }: { ids: string[]; password: string }) {
  const [urls, setUrls] = useState<(string | null)[]>(() => ids.map(() => null));
  const [failed, setFailed] = useState(false);
  const key = ids.join();
  useEffect(() => {
    const gone = new AbortController();
    let made: string[] = [];
    Promise.all(
      key.split(",").map(async (id) => {
        const response = await fetch(`/api/be/claude-cli/images/${id}`, { headers: ownerHeaders(password), signal: gone.signal });
        if (!response.ok) throw new Error(String(response.status));
        return response.blob();
      }),
    ).then(
      (blobs) => {
        if (gone.signal.aborted) return;
        made = blobs.map((blob) => URL.createObjectURL(blob));
        setUrls(made);
      },
      () => !gone.signal.aborted && setFailed(true),
    );
    return () => {
      gone.abort();
      made.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [key, password]);
  if (failed) return <p className="ml-auto text-sm text-muted">Không tải được ảnh gửi kèm.</p>;
  return <ImageRow urls={urls} />;
}
