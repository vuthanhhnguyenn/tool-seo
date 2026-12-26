"use client"; // change one point of a picture, make it again, or go back to an earlier one

import type { ArticleDetail } from "@seo/shared";
import { useState } from "react";
import { Modal } from "../../../_components/modal";
import { SlidingTabs } from "../../../_components/sliding-tabs";
import { button, field, primary } from "../../../_components/ui";

type Picture = ArticleDetail["images"][number];
export type PictureOrder = { change: string } | { shot: string };

const MAX_LENGTH = 1000;
const COMMON = [
  "Cho ảnh giống ảnh chụp thật hơn: thấy thớ giấy, nếp gấp tự nhiên, bóng đổ mềm.",
  "Bỏ chữ và logo lạ trên sản phẩm, để mặt trơn.",
  "Đổi nền sáng màu, gọn, bỏ bớt đồ vật xung quanh.",
  "Cho sản phẩm to hơn, nằm giữa khung hình.",
];

type Props = {
  image: Picture;
  number: number;
  urlOf: (imageId: string) => string;
  /** The picture on show: a file of the tool or one on the website. */
  current: string | undefined;
  busy: boolean;
  /** Why no picture can be made now; empty when it can. */
  makerProblem: string;
  onOrder: (order: PictureOrder) => void;
  onUseVersion: (imageId: string) => void;
  onClose: () => void;
};

export function PictureEditor({ image, number, urlOf, current, busy, makerProblem, onOrder, onUseVersion, onClose }: Props) {
  // A licensed photo of someone else is not altered, only replaced.
  const editable = Boolean(image.generatedImageId) && !image.credit;
  const [way, setWay] = useState<"change" | "again">(editable ? "change" : "again");
  const [change, setChange] = useState("");
  const [shot, setShot] = useState(image.shot);
  const versions = image.versions ?? [];
  const text = (way === "change" ? change : shot).trim();
  const blocked = busy || !text || makerProblem !== "";

  return (
    <Modal wide title={`Sửa ảnh ${number}`} description={image.alt} onClose={onClose}>
      <div className="mt-4 flex flex-col gap-4">
        {current && <img className="max-h-[38dvh] w-full rounded-lg bg-raised object-contain" src={current} alt={image.alt} />}
        {image.change && <p className="break-words text-sm text-muted">Lần sửa gần nhất: {image.change}</p>}
        {editable && (
          <SlidingTabs as="links" className="self-start max-sm:w-full" label="Cách sửa ảnh" value={way} onChange={setWay}
            tabs={[{ id: "change", label: "Sửa một chỗ" }, { id: "again", label: "Vẽ lại cả ảnh" }]} />
        )}
        <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); if (!blocked) onOrder(way === "change" ? { change: text } : { shot: text }); }}>
          {way === "change" ? (
            <>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Cần sửa gì trong ảnh này?</span>
                <textarea className={field} rows={3} maxLength={MAX_LENGTH} value={change} onChange={(event) => setChange(event.target.value)}
                  placeholder="Ví dụ: quai túi phải dán ở mặt trong miệng túi, bỏ miếng giấy vuông bên ngoài" />
                <span className="text-xs text-muted">Nói rõ vật nào, ở đâu, sửa thành thế nào. AI giữ nguyên phần bạn không nhắc tới. Mỗi lần nên sửa một hoặc hai điểm.</span>
              </label>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Yêu cầu hay dùng">
                {COMMON.map((line) => (
                  <button key={line} type="button" className={`${button} btn-sm h-auto whitespace-normal text-left`} disabled={change.includes(line)}
                    onClick={() => setChange((now) => [now.trim(), line].filter(Boolean).join("\n").slice(0, MAX_LENGTH))}>{line.split(/[:,]/)[0].replace(/\.$/, "")}</button>
                ))}
              </div>
            </>
          ) : (
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Cảnh cần vẽ</span>
              <textarea className={field} rows={4} maxLength={MAX_LENGTH} value={shot} onChange={(event) => setShot(event.target.value)} />
              <span className="text-xs text-muted">Ghi sản phẩm, chất liệu, đang đóng hay mở, mặt nền và góc chụp. AI tự thêm cấu tạo hộp, túi cho đúng.</span>
            </label>
          )}
          {makerProblem && <p role="status" className="rounded-lg bg-warn/8 p-3 text-sm text-warn">{makerProblem}</p>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 flex-1 basis-60 text-xs text-muted">Ảnh mới chờ bạn duyệt rồi mới vào bài. Ảnh đang có được giữ lại để đổi về khi cần.</p>
            <button type="submit" className={primary} disabled={blocked}>{way === "change" ? "Sửa ảnh" : "Vẽ lại ảnh"}</button>
          </div>
        </form>
        {versions.length > 0 && (
          <section className="flex flex-col gap-2 border-t border-line pt-4">
            <h3 className="text-sm font-semibold">Các bản trước</h3>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {versions.map((version) => (
                <li key={version.generatedImageId} className="flex flex-col gap-1.5 text-xs text-muted">
                  <img className="aspect-[3/2] w-full rounded-lg bg-raised object-cover" loading="lazy" src={urlOf(version.generatedImageId)} alt={version.change ?? "Bản ảnh trước"} />
                  <span className="line-clamp-2" title={version.change}>{version.change ?? (version.publishedUrl ? "Đã lên website" : "Bản đầu")}</span>
                  <button type="button" className={`${button} btn-sm`} disabled={busy} onClick={() => onUseVersion(version.generatedImageId)}>Dùng bản này</button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Modal>
  );
}
