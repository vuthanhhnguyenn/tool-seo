import { WritingBatchCreateSchema } from "@seo/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { forwardToBe } from "@/lib/be-proxy";
import { cancelWritingBatch, createWritingBatch, loadBatchOutline, previewWritingBatch, retryWritingBatchArticle } from "./batch-api";

const selection = { topics: [{ keyword: "hộp carton", notes: "" }], voices: ["tu_van", "chuyen_gia"] } as const;
const topics = { topics: [...selection.topics], voices: [...selection.voices] };

afterEach(() => vi.unstubAllGlobals());

describe("writing batch proxy contract", () => {
  it.each([false, true])("honors preview.canRun=%s through the Next proxy", async (canRun) => {
    const estimateVersion = "a".repeat(64);
    const requestId = "2b9801b6-ab19-4b27-a356-07117b398c9c";
    const backend = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
      estimateVersion, mode: "mock", topicCount: 1, articleCount: 2,
      sources: { clusterTopics: 0, keywordTopics: 1, externalLookups: 0 },
      estimatedCost: 0, currency: "USD", costCap: 0, cost: "0 USD (mock)", source: "Mock",
      priceStatus: "disabled", canRun, reason: canRun ? "Chế độ mock" : "Writer chưa chạy",
    })).mockResolvedValueOnce(Response.json({ batchId: "batch-1", mode: "mock", status: "queued" }, { status: 202 }));
    const browser = vi.fn(async (path: string, init: RequestInit) => {
      const request = new Request(new URL(path, "http://next.test"), init);
      return forwardToBe({
        method: request.method,
        path: new URL(request.url).pathname.split("/").slice(3),
        search: "", body: await request.arrayBuffer(), contentType: request.headers.get("content-type"),
        userEmail: "mock@example.test",
      }, { BE_URL: "http://nest.test", BE_API_KEY: "test-only" }, backend);
    });
    vi.stubGlobal("fetch", browser);

    const preview = await previewWritingBatch(topics);
    expect(preview).toMatchObject({ mode: "mock", canRun, topicCount: 1, articleCount: 2 });
    const [url, request] = backend.mock.calls[0];
    expect(url).toBe("http://nest.test/writing-batches/preview");
    expect(JSON.parse(await new Response(request?.body).text())).toEqual(topics);

    if (!canRun) {
      await expect(createWritingBatch(topics, preview, requestId)).rejects.toThrow("Chưa thể xác nhận dự toán");
      expect(backend).toHaveBeenCalledTimes(1);
      return;
    }

    await expect(createWritingBatch(topics, preview, requestId)).resolves.toEqual({ batchId: "batch-1", mode: "mock" });
    const [createUrl, createRequest] = backend.mock.calls[1];
    expect(createUrl).toBe("http://nest.test/writing-batches");
    expect(WritingBatchCreateSchema.parse(JSON.parse(await new Response(createRequest?.body).text()))).toMatchObject({
      ...topics, requestId, confirmation: { estimateVersion, costCap: 0 },
    });
  });

  it("uses the frozen outline's exact keyword and ID for preview and confirmed live create", async () => {
    const snapshotId = `snap_${"b".repeat(32)}`;
    const snapshot = { snapshotId, focusKeyword: "Hộp Carton" };
    const estimateVersion = "a".repeat(64);
    const requestId = "2b9801b6-ab19-4b27-a356-07117b398c9c";
    const previewData = {
      estimateVersion, mode: "live", topicCount: 1, articleCount: 1,
      sources: { clusterTopics: 0, keywordTopics: 1, externalLookups: 0 },
      estimatedCost: 0.12, currency: "USD", costCap: 0.25, cost: "0.12 USD", source: "Bảng giá",
      priceStatus: "known", canRun: true, reason: "",
    };
    const browser = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ status: "draft", outlineVersionId: 31, focusKeyword: "Từ khóa hiện tại", outline: { snapshot } }))
      .mockResolvedValueOnce(Response.json(snapshot))
      .mockResolvedValueOnce(Response.json(previewData))
      .mockResolvedValueOnce(Response.json({ batchId: "batch-live", mode: "live" }, { status: 202 }));
    vi.stubGlobal("fetch", browser);

    const topic = await loadBatchOutline(12);
    expect(topic).toEqual({ keyword: "Hộp Carton", snapshotId });
    const live = { mode: "live" as const, topics: [{ ...topic, notes: "" }], voices: ["tu_van" as const] };
    const preview = await previewWritingBatch(live);
    expect(preview).toMatchObject({ mode: "live", estimatedCost: 0.12, costCap: 0.25 });
    if (preview.mode !== "live") throw new Error("Expected a live preview");
    await expect(createWritingBatch(live, { ...preview, priceStatus: "unavailable" }, requestId)).rejects.toThrow();
    await expect(createWritingBatch(live, { ...preview, costCap: 0 }, requestId)).rejects.toThrow();
    expect(browser).toHaveBeenCalledTimes(3);
    await expect(createWritingBatch(live, preview, requestId)).resolves.toEqual({ batchId: "batch-live", mode: "live" });
    expect(browser).toHaveBeenNthCalledWith(1, "/api/be/writing/articles/12", expect.anything());
    expect(browser).toHaveBeenNthCalledWith(2, "/api/be/writing/articles/12/outline/snapshot", expect.objectContaining({
      method: "POST", body: '{"outlineVersionId":31}',
    }));
    expect(browser).toHaveBeenNthCalledWith(3, "/api/be/writing-batches/preview", expect.objectContaining({ body: JSON.stringify(live) }));
    expect(browser).toHaveBeenNthCalledWith(4, "/api/be/writing-batches", expect.objectContaining({
      body: JSON.stringify({ ...live, requestId, confirmation: { estimateVersion, costCap: 0.25 } }),
    }));
  });

  it.each([
    { status: "outline_review", outlineVersionId: 31 },
    { status: "draft", outlineVersionId: 31, draft: { generationMode: "mock" } },
  ])("does not freeze an ineligible outline (%j)", async (detail) => {
    const browser = vi.fn(async () => Response.json(detail));
    vi.stubGlobal("fetch", browser);
    await expect(loadBatchOutline(12)).rejects.toThrow();
    expect(browser).toHaveBeenCalledTimes(1);
  });

  it("surfaces a stale outline response without using the embedded snapshot", async () => {
    const browser = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({
        status: "draft", outlineVersionId: 31, outline: { snapshot: { snapshotId: `snap_${"a".repeat(32)}` } },
      }))
      .mockResolvedValueOnce(Response.json({ detail: "Dàn ý đã thay đổi." }, { status: 409 }));
    vi.stubGlobal("fetch", browser);
    await expect(loadBatchOutline(12)).rejects.toThrow("Dàn ý đã thay đổi.");
    expect(browser).toHaveBeenCalledTimes(2);
  });

  it("targets one failed article on retry and sends an empty cancel request", async () => {
    const browser = vi.fn(async () => Response.json({ mode: "mock" }));
    vi.stubGlobal("fetch", browser);
    await retryWritingBatchArticle("batch-1", 13);
    await cancelWritingBatch("batch-1");
    expect(browser).toHaveBeenNthCalledWith(1, "/api/be/writing-batches/batch-1/retry", expect.objectContaining({ method: "POST", body: '{"articleIds":[13]}' }));
    expect(browser).toHaveBeenNthCalledWith(2, "/api/be/writing-batches/batch-1/cancel", expect.objectContaining({ method: "POST", body: "{}" }));
  });
});
