import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { isActive } from "../../_components/sidebar";
import { BatchList } from "./batch-list";

const { load } = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("@/lib/use-load", () => ({ useLoad: load }));

it("renders the empty batch list and a creation link", () => {
  load.mockReturnValue({ data: { batches: [], total: 0, hasActive: false } });
  const html = renderToStaticMarkup(<BatchList />);
  expect(html).toContain("Chưa có lượt viết nào");
  expect(html).toContain('href="/writing/batches/new"');
});

it("renders running and completed batches with detail links", () => {
  load.mockReturnValue({ data: { batches: [
    { batchId: "wb_1", mode: "mock", status: "running", groups: [] },
    { batchId: "wb_2", mode: "live", status: "completed", groups: [], budget: { actualCost: 0.25 } },
  ], total: 2, hasActive: true } });
  const html = renderToStaticMarkup(<BatchList />);
  expect(html).toContain('href="/writing/batches/wb_1"');
  expect(html).toContain('href="/writing/batches/wb_2"');
  expect(html).toContain("Đang viết");
  expect(html).toContain("Đã hoàn tất");
  expect(html).toContain("0,25 USD");
  expect(isActive("/writing/batches", "/writing/batches/wb_1")).toBe(true);
  expect(isActive("/writing", "/writing/batches")).toBe(false);
});
