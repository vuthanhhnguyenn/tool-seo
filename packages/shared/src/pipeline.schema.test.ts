import { describe, expect, it } from "vitest";
import {
  AddPipelineItemSchema,
  CreatePipelineSchema,
  SeoPipelineSchema,
  UpdatePipelineItemSchema,
} from "./pipeline.schema";

describe("pipeline.schema", () => {
  it("parses create and item payloads with sensible defaults", () => {
    expect(CreatePipelineSchema.parse({ name: "  Chiến dịch hộp carton  ", researchRunId: 12 })).toEqual({
      name: "Chiến dịch hộp carton",
      researchRunId: 12,
    });
    expect(AddPipelineItemSchema.parse({ clusterId: 5, focusKeyword: "hộp carton 3 lớp" })).toEqual({
      clusterId: 5,
      focusKeyword: "hộp carton 3 lớp",
      clusterKeywords: [],
      targetKind: "new",
    });
    expect(UpdatePipelineItemSchema.parse({ competitorRunId: 44, stage: "competitor_ready" })).toEqual({
      competitorRunId: 44,
      stage: "competitor_ready",
    });
  });

  it("validates a full SeoPipeline document", () => {
    const parsed = SeoPipelineSchema.parse({
      id: "pipe_abc123",
      name: "Hộp carton Q4",
      researchRunId: 7,
      items: [
        {
          clusterId: 10,
          focusKeyword: "hộp carton đóng hàng",
          clusterKeywords: ["mua hộp carton", "giá hộp carton"],
          targetKind: "existing",
          sourceUrl: "https://hupuna.com/hop-carton",
          competitorRunId: 21,
          articleId: 64,
          stage: "writing",
          updatedAt: "2026-12-18T08:00:00.000Z",
        },
      ],
      createdBy: "dev@hupuna.local",
      createdAt: "2026-12-18T08:00:00.000Z",
      updatedAt: "2026-12-18T08:00:00.000Z",
    });
    expect(parsed.items[0].stage).toBe("writing");
    expect(parsed.items[0].competitorJobId).toBeNull();
  });

  it("accepts one researched keyword instead of a research run, and old pipelines without auto", () => {
    expect(
      CreatePipelineSchema.parse({ name: "a", focusKeyword: " mã fefco ", auto: { until: "draft" } }),
    ).toEqual({ name: "a", focusKeyword: "mã fefco", keywords: [], competitorRunId: null, auto: { until: "draft", pageType: "blog", frame: "auto", facts: "" } });
    expect(CreatePipelineSchema.safeParse({ name: "a" }).success).toBe(false);
    expect(
      SeoPipelineSchema.parse({ id: "p", name: "a", researchRunId: 3, createdBy: "", createdAt: "", updatedAt: "" }).auto,
    ).toBeNull();
  });
});
