import type { DraftDoc } from "@seo/shared";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LinkPanel } from "./link-panel";

const suggestion = {
  sectionIndex: 0, targetId: "post:1", anchor: "Hộp 5 lớp", quote: "Hộp 5 lớp chắc.", start: 0, end: 9,
  versionId: 7, url: "https://x.vn/5-lop/", title: "Trang năm lớp", kind: "internal" as const, reason: "Người đọc cần xem thêm.",
};

function docWith(versionId: number, links: DraftDoc["links"] = []): DraftDoc {
  return {
    draft: { intro: "Mở bài.", sections: [{ heading: "Một", text: "Hộp 5 lớp chắc." }] },
    faq: [], incomplete: [], links,
    linkSuggestions: { suggestions: [suggestion], note: "", versionId },
  } as unknown as DraftDoc;
}

const render = (doc: DraftDoc, draftVersionId: number | null) =>
  renderToStaticMarkup(
    <LinkPanel base="/b" doc={doc} draftVersionId={draftVersionId} flush={async () => true} busy={false} saveLinks={vi.fn()} />,
  );

describe("LinkPanel stored suggestions", () => {
  it("shows suggestions saved for the current version without a click", () => {
    const html = render(docWith(7), 7);
    expect(html).toContain("Hộp 5 lớp");
    expect(html).toContain("Trang năm lớp");
    expect(html).toContain("Nhận");
  });

  it("ignores suggestions made for another version", () => {
    const html = render(docWith(6), 7);
    expect(html).not.toContain("Trang năm lớp");
  });

  it("hides a suggestion that is already accepted", () => {
    const html = render(docWith(7, [{ sectionIndex: 0, anchor: "Hộp 5 lớp", url: suggestion.url, kind: "internal" }]), 7);
    expect(html).not.toContain("Người đọc cần xem thêm.");
  });
});
