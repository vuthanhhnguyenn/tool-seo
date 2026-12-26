"use client"; // brings pictures made in the tool to the website, by the user's own upload

import { SiteImageStatusSchema, type ArticleDetail } from "@seo/shared";
import { useEffect, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { button, Problem } from "../../../_components/ui";
import { ArticleDetailSchema } from "../../_utils/article-contract";
import { downloadPicture, newestOnWebsite, notOnWebsite, uploadedAs, uploadStem } from "../_utils/website-images";

type Props = {
  articleId: number;
  images: ArticleDetail["images"];
  focusKeyword: string;
  disabled: boolean;
  onImages: (images: ArticleDetail["images"]) => void;
};

export function WebsiteImages({ articleId, images, focusKeyword, disabled, onImages }: Props) {
  const [siteUrl, setSiteUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<"download" | "find" | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const waiting = notOnWebsite(images).map((image) => ({ image, stem: uploadStem(image, focusKeyword, images.indexOf(image)) }));

  useEffect(() => {
    let left = false;
    callBe(SiteImageStatusSchema, "image-sources/site/status")
      .then((status) => { if (!left) setSiteUrl(status.siteUrl); })
      .catch((cause) => { if (!left) setError(errorMessage(cause)); });
    return () => { left = true; };
  }, []);

  async function run(kind: "download" | "find", work: () => Promise<string>) {
    setBusy(kind);
    setNote("");
    setError(null);
    try {
      setNote(await work());
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }

  const download = () => run("download", async () => {
    for (const { image, stem } of waiting) {
      await downloadPicture(articleId, image, stem);
      // Browsers drop downloads that start in the same instant.
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    return `Đã tải ${waiting.length} ảnh về máy. Nếu trình duyệt hỏi, hãy cho phép tải nhiều file.`;
  });

  const find = (site: string) => run("find", async () => {
    const pictures = await newestOnWebsite(site);
    let found = 0;
    // One after the other: each answer carries the whole list.
    for (const { image, stem } of waiting) {
      const uploaded = uploadedAs(stem, pictures);
      if (!uploaded) continue;
      const next = await callBe(ArticleDetailSchema, `writing/articles/${articleId}/images/published`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ imageId: image.generatedImageId, ...uploaded }),
      });
      onImages(next.images);
      found++;
    }
    const lost = waiting.length - found;
    return lost ? `Nhận được ${found} ảnh, còn ${lost} ảnh chưa thấy trên website. Tải ảnh từ trang Thư viện, giữ nguyên tên file, rồi bấm lại.` : "";
  });

  if (waiting.length === 0) {
    return images.some((image) => image.publishedUrl) ? <p role="status" className="text-sm text-ok">Ảnh đã có trên website. Bấm Copy bài rồi dán vào tab Mã của WordPress.</p> : null;
  }
  const off = disabled || busy !== null;
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-label="Đưa ảnh lên website">
      <h3 className="font-semibold">Đưa {waiting.length} ảnh lên website trước khi copy</h3>
      <p className="max-w-[70ch] text-sm text-muted">
        WordPress bỏ ảnh dán kèm trong bài. Tải ảnh về máy, kéo tất cả vào trang tải ảnh của WordPress, xong thì quay lại đây bấm Nhận ảnh.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={button} disabled={off} onClick={() => void download()}>
          {busy === "download" ? "Đang tải…" : `Tải ${waiting.length} ảnh về máy`}
        </button>
        {siteUrl && <a className={button} href={new URL("/wp-admin/media-new.php", siteUrl).href} target="_blank" rel="noopener noreferrer">Mở trang tải ảnh</a>}
        <button type="button" className={button} disabled={off || !siteUrl} onClick={() => siteUrl && void find(siteUrl)}>
          {busy === "find" ? "Đang tìm…" : "Nhận ảnh"}
        </button>
      </div>
      {note && <p role="status" className="text-sm text-muted">{note}</p>}
      {error && <Problem message={error} />}
    </section>
  );
}
