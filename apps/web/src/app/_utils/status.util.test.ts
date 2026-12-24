import { ArticleStatusSchema, JobStateSchema, KeywordStatusSchema, RunStatusSchema } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { statusInfo } from "./status.util";

describe("statusInfo", () => {
  it("covers all current shared statuses", () => {
    for (const [kind, values] of [
      ["article", ArticleStatusSchema.options],
      ["run", RunStatusSchema.options],
      ["job", JobStateSchema.options],
      ["keyword", KeywordStatusSchema.options],
    ] as const) {
      for (const value of values) expect(statusInfo(kind, value).label).not.toBe(value);
    }
  });

  it("uses Vietnamese labels and separates waiting, running, done, and failed states", () => {
    expect(statusInfo("article", "new")).toEqual({ tone: "wait", label: "Mới tạo" });
    expect(statusInfo("article", "outline_review")).toEqual({ tone: "wait", label: "Chờ duyệt dàn ý" });
    expect(statusInfo("article", "draft")).toEqual({ tone: "wait", label: "Đang soạn bài" });
    expect(statusInfo("article", "approved")).toEqual({ tone: "done", label: "Đã duyệt" });
    expect(statusInfo("article", "writing")).toEqual({ tone: "wait", label: "Chờ viết bài" });
    expect(statusInfo("run", "awaiting_budget").running).toBeUndefined();
    expect(statusInfo("run", "done").tone).toBe("done");
    expect(statusInfo("run", "failed").tone).toBe("error");
    expect(statusInfo("job", "delayed").tone).toBe("wait");
    expect(statusInfo("job", "active").running).toBe(true);
    expect(statusInfo("sync", "completed").tone).toBe("done");
    expect(statusInfo("sync", "failed").tone).toBe("error");
    expect(statusInfo("rule", "H")).toEqual({ tone: "error", label: "Cần sửa" });
    expect(statusInfo("rule", "W")).toEqual({ tone: "wait", label: "Gợi ý" });
    expect(statusInfo("rule", "pass")).toEqual({ tone: "done", label: "Đạt" });
  });

  it("preserves unknown labels in gray", () => {
    expect(statusInfo("article", "archived")).toEqual({ tone: "idle", label: "archived" });
    expect(statusInfo("article", "constructor")).toEqual({ tone: "idle", label: "constructor" });
  });
});
