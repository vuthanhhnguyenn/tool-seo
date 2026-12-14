import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CompareSection, VariantCompare } from "./variant-compare";

const variants = [{ articleId: 1, label: "Tư vấn", mock: true }, { articleId: 2, label: "Chuyên gia" }];
const onView = vi.fn();

describe("VariantCompare", () => {
  it("renders the viewed, selected and approved states independently", () => {
    const html = renderToStaticMarkup(
      <VariantCompare variants={variants} viewedId={2} selectedId={1} approvedId={1}
        flush={async () => true} getReadingAnchor={() => null} onView={onView} onSelect={vi.fn()} />,
    );
    expect(html).toMatch(/Tư vấn.*Đã chọn.*Đã duyệt.*Chuyên gia.*Đang xem/);
    expect(html).toContain("Chọn bản này");
    expect(html.match(/Giả lập/g)).toHaveLength(1);
    expect(html).toMatch(/Tư vấn.*Giả lập.*Đã chọn/);
  });

  it("renders a stable match from the peer while retaining the sole editable section", () => {
    const html = renderToStaticMarkup(
      <CompareSection sectionId="a" peerLabel="Chuyên gia" peerSections={[
        { sectionId: "b", heading: "Sai mục", text: "B" },
        { sectionId: "a", heading: "Đúng mục", text: "A" },
      ]}>
        <textarea defaultValue="Nội dung đang sửa" />
      </CompareSection>,
    );
    expect(html).toContain("Đúng mục");
    expect(html).not.toContain("Sai mục");
    expect(html.match(/<textarea/g)).toHaveLength(1);
  });

  it("explains when the other version lacks the current section", () => {
    const html = renderToStaticMarkup(
      <CompareSection sectionId="a" peerLabel="Chuyên gia" peerSections={[]}>Nội dung đang xem</CompareSection>,
    );
    expect(html).toContain("Bản này thiếu mục tương ứng.");
    expect(html).toContain("Nội dung đang xem");
  });
});
