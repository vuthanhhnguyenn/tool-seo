import { afterEach, describe, expect, it, vi } from "vitest";
import { BeHttpError } from "@/lib/be-client";
import { approveWritingArticle, getWritingGroup, groupedArticleUrl, selectWritingVariant } from "./group-contract";

afterEach(() => vi.unstubAllGlobals());

describe("writing group routes", () => {
  it("validates group membership data before exposing comparison", async () => {
    const group = { id: "group-a", batchId: "batch-a", snapshotId: "snap-a", revision: 4,
      selectedArticleId: 7, approvedArticleId: null, approvedVersionId: null,
      variants: [{ articleId: 7, voice: "tu_van", status: "draft", mode: "mock" }] };
    const fetch = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(group)))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...group, revision: undefined })));
    vi.stubGlobal("fetch", fetch);
    await expect(getWritingGroup("group-a")).resolves.toEqual(group);
    await expect(getWritingGroup("group-a")).rejects.toThrow();
    expect(fetch.mock.calls[0][0]).toBe("/api/be/writing/groups/group-a");
  });

  it("exposes 409 and sends grouped revisions without changing the legacy payload", async () => {
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(new Response(
      JSON.stringify({ detail: "Bản đã thay đổi" }), { status: 409 },
    )));
    vi.stubGlobal("fetch", fetch);
    await expect(selectWritingVariant("group-a", {
      articleId: 7, expectedVersionId: 12, expectedRevision: 4, confirmUnapprove: false,
    })).rejects.toBeInstanceOf(BeHttpError);
    await expect(approveWritingArticle(7, 12, 4)).rejects.toMatchObject({ status: 409 });
    await expect(approveWritingArticle(7, 12)).rejects.toMatchObject({ status: 409 });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ draftVersionId: 12, expectedRevision: 4 });
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ draftVersionId: 12 });
  });

  it("encodes the stable reading anchor in the local article URL", () => {
    const url = new URL(groupedArticleUrl(7, "g&2", { sectionId: "h2/a", offset: -235.6 }), "https://local.test");
    expect(url.pathname).toBe("/writing/7");
    expect(Object.fromEntries(url.searchParams)).toEqual({ group: "g&2", section: "h2/a", offset: "-236" });
  });
});
