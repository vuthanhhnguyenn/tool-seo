import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BatchAccess, BatchEntry } from "./batch-access";
import { BatchComposer } from "./batch-composer";
import { BatchStatus, type BatchDetail } from "./batch-status";
import { BatchTopics } from "./batch-topics";

const { useLoad } = vi.hoisted(() => ({ useLoad: vi.fn() }));
vi.mock("@/lib/use-load", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/use-load")>(),
  useLoad,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

describe("batch writing", () => {
  it.each([
    { data: null, error: null },
    { data: null, error: "404" },
    { data: { mode: "mock", canRun: false }, error: null },
  ])("keeps the entry point and composer hidden until mock is ready (%j)", (capability) => {
    useLoad.mockReturnValue({ ...capability, reload: vi.fn() });
    expect(renderToStaticMarkup(<BatchEntry />)).toBe("");
    expect(renderToStaticMarkup(<BatchAccess />)).not.toContain("Xem dự toán");
  });

  it("shows the mock entry point and composer when the API reports readiness", () => {
    useLoad.mockImplementation((_schema, path) => ({
      data: path === "writing-batches/capabilities" ? { mode: "mock", canRun: true } : [], error: null,
    }));
    expect(renderToStaticMarkup(<BatchEntry />)).toContain('href="/writing/batches/new"');
    const html = renderToStaticMarkup(<BatchAccess />);
    expect(html).toContain("Tạo lượt viết thử (mock)");
    expect(html).not.toContain("Live (tính phí)");
  });

  it("lets a live-only team enter direct keywords without selecting an existing article", () => {
    useLoad.mockImplementation((schema, path) => ({
      data: schema.parse(path === "writing-batches/capabilities"
        ? { mode: "mock", canRun: false, live: { canRun: true } }
        : [
          { id: 12, focusKeyword: "Hộp carton", title: "Dàn ý carton", status: "draft", updatedAt: "2026-12-14" },
          { id: 13, focusKeyword: "Màng PE", title: "Dàn ý chưa duyệt", status: "outline_review", updatedAt: "2026-12-14" },
        ]),
      error: null,
    }));
    expect(renderToStaticMarkup(<BatchEntry />)).toContain('href="/writing/batches/new"');
    const html = renderToStaticMarkup(<BatchAccess />);
    expect(html).toContain("Hệ thống sẽ chuẩn bị dàn ý");
    expect(html).toContain("Từ khóa chính, mỗi dòng một từ khóa");
    expect(html).not.toContain("Chọn bài viết");
    expect(html).toMatch(/<button[^>]+disabled=""[^>]*>Xem dự toán<\/button>/);
    expect(html).not.toContain("Dàn ý carton (#12)");
    expect(html).not.toContain("Mock (chạy thử)");
    expect(html).not.toContain("Xác nhận chi phí và chạy Live");
  });

  it("offers both modes and defaults to mock when both are ready", () => {
    useLoad.mockImplementation((schema, path) => ({
      data: schema.parse(path === "writing-batches/capabilities"
        ? { mode: "mock", canRun: true, live: { canRun: true } }
        : []),
      error: null,
    }));
    const html = renderToStaticMarkup(<BatchAccess />);
    expect(html).toContain('<option value="mock" selected="">Mock (chạy thử)</option>');
    expect(html).toContain('<option value="live">Live (tính phí)</option>');
    expect(html).toContain("Từ khóa chính, mỗi dòng một chủ đề");
  });

  it("requires a preview before offering to run a batch", () => {
    const html = renderToStaticMarkup(
      <BatchComposer clusters={[]} onPreview={vi.fn()} onStart={vi.fn()} />,
    );
    expect(html).toContain("Xem dự toán");
    expect(html).toContain("Tạo lượt viết thử (mock)");
    expect(html).not.toContain("Xác nhận chạy");
  });

  it("keeps Live cost estimate confirmation and explains batch outline preparation", () => {
    const html = renderToStaticMarkup(
      <BatchComposer mode="live" clusters={[]} onPreview={vi.fn()} onStart={vi.fn()} />,
    );
    expect(html).toContain("Hệ thống sẽ chuẩn bị dàn ý");
    expect(html).toContain("Live có thể phát sinh chi phí");
    expect(html).toContain("Xem dự toán");
    expect(html).not.toContain("Xác nhận chi phí và chạy Live");
  });

  it("keeps the ready variant directly accessible beside a failed variant", () => {
    const html = renderToStaticMarkup(<BatchTopics onRetry={vi.fn()} topics={[{
      id: "hộp", keyword: "Hộp carton", status: "attention",
      variants: [
        { key: "a", label: "Tư vấn", href: "/writing/12", progress: "3/3 mục" },
        { key: "b", label: "Chuyên gia", error: "Máy chủ tạm bận", retry: true },
      ],
    }]} />);
    expect(html).toContain('href="/writing/12"');
    expect(html).toContain("3/3 mục");
    expect(html).toContain("Máy chủ tạm bận");
    expect(html.match(/Thử lại —/g)).toHaveLength(1);
  });

  it("disables retry while another batch action is pending", () => {
    const html = renderToStaticMarkup(<BatchTopics actionsDisabled onRetry={vi.fn()} topics={[{
      id: "hộp", keyword: "Hộp carton", status: "attention",
      variants: [{ key: "a", label: "Tư vấn", status: "Lỗi", retry: true }],
    }]} />);
    expect(html).toMatch(/<button[^>]+disabled=""[^>]*>Thử lại — Tư vấn<\/button>/);
    expect(html).toContain("Lỗi");
  });

  it("shows mock status with only the completed variant linked and the failed variant retryable", () => {
    const data: BatchDetail = {
      batchId: "example", mode: "mock", status: "partial", reason: null, canCancel: false,
      groups: [{
        groupId: "carton", keyword: "Hộp carton", approvedArticleId: null,
        articles: [
          { articleId: 12, tone: "tu_van", status: "ready", completedSections: 1, totalSections: 1, openUrl: "/writing/12", canRetry: false },
          { articleId: 13, tone: "chuyen_gia", status: "failed", completedSections: 0, totalSections: 1, openUrl: "/writing/13", canRetry: true },
        ],
      }],
    };
    useLoad.mockImplementation((schema) => ({ data: schema.parse(data), error: null }));
    const html = renderToStaticMarkup(<BatchStatus batchId="example" />);
    expect(html).toContain("Hoàn tất một phần");
    expect(html).toContain("0 USD (mock)");
    expect(html).toContain('href="/writing/12"');
    expect(html).not.toContain('href="/writing/13"');
    expect(html).toContain("Thử lại — Chuyên gia");
    expect(html).not.toContain("Hủy phần chưa xong");
  });

  it.each([0.04725, null])("shows the live budget without inventing actual cost (%s)", (actualCost) => {
    const data: BatchDetail = {
      batchId: "live-example", mode: "live", status: "running", reason: null, canCancel: true,
      budget: { currency: "USD", actualCost, costCap: 0.5 },
      groups: [],
    };
    useLoad.mockImplementation((schema) => ({ data: schema.parse(data), error: null }));
    const html = renderToStaticMarkup(<BatchStatus batchId={data.batchId} />);
    expect(html).toContain("Live");
    expect(html).toContain(actualCost === null ? "Chưa có chi phí thực tế" : "Chi phí thực tế 0.04725 USD");
    expect(html).toContain("Trần 0.5 USD");
    expect(html).not.toContain("(mock)");
  });
});

it("batch creation entry opens the new route", () => {
  useLoad.mockReturnValue({ data: { mode: "mock", canRun: true }, error: null });
  expect(renderToStaticMarkup(<BatchEntry />)).toContain('href="/writing/batches/new"');
});
