import type { WebImage } from "@seo/shared";

/** Pictures from any website, to look at. No button to use them: nobody has checked the rights. */
export function WebReferences({ images }: { images: WebImage[] }) {
  return (
    <details className="border-t border-line p-3 text-xs text-muted">
      <summary className="cursor-pointer text-sm">Xem {images.length} ảnh trên mạng để tham khảo</summary>
      <p className="mt-2">Chưa rõ quyền dùng. Muốn đưa vào bài, bạn xin phép chủ ảnh rồi bấm Tải ảnh lên.</p>
      <ul className="mt-2 grid grid-cols-3 gap-2">
        {images.map((image) => (
          <li key={image.url} className="min-w-0">
            <a href={image.pageUrl} target="_blank" rel="noopener noreferrer" title={image.title} className="flex flex-col gap-1 hover:underline">
              <img className="aspect-[4/3] w-full rounded-md bg-raised object-cover" src={image.previewUrl} alt={image.title} loading="lazy" referrerPolicy="no-referrer" />
              <span className="truncate">{image.domain}</span>
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}
