import { describe, expect, it } from "vitest";
import { CompanyInfoSchema } from "./catalog.schema";
import {
  ClusterSchema,
  ClusterTargetSchema,
  CreateRunSchema,
  KeywordEditSchema,
  KeywordEditsSchema,
  KeywordSchema,
} from "./keyword.schema";

describe("ClusterTargetSchema", () => {
  it("parses existing, new, and later targets", () => {
    expect(ClusterTargetSchema.parse({
      kind: "existing", url: "https://example.com/page", title: "Bài cũ", reason: "Phù hợp",
    }).kind).toBe("existing");
    expect(ClusterTargetSchema.parse({ kind: "new", title: "Bài mới", reason: "Chưa có" }).kind).toBe("new");
    expect(ClusterTargetSchema.parse({ kind: "later", reason: "Để sau" }).kind).toBe("later");
  });

  it("requires an existing URL and non-empty reasons", () => {
    expect(ClusterTargetSchema.safeParse({
      kind: "existing", title: "Bài cũ", reason: "Phù hợp",
    }).success).toBe(false);
    expect(ClusterTargetSchema.safeParse({ kind: "new", title: "Bài mới", reason: "" }).success).toBe(false);
  });
});

describe("ClusterSchema target", () => {
  it("accepts an unmapped null target", () => {
    expect(ClusterSchema.parse({
      id: 1,
      name: { ai: "Cụm", edited: null, editedBy: null, editedAt: null },
      headKeywordId: { ai: 1, edited: null, editedBy: null, editedAt: null },
      intent: { ai: "informational", edited: null, editedBy: null, editedAt: null },
      reason: "Lý do",
      evidence: [],
      ownPosition: null,
      flagged: false,
      target: null,
    }).target).toBeNull();
  });
});

describe("CreateRunSchema", () => {
  const run = (seeds: string[]) =>
    CreateRunSchema.safeParse({ seeds, groupId: 36 }).success;
  it("takes 1 to 5 seeds", () => {
    expect(run(["a"])).toBe(true);
    expect(run([])).toBe(false);
    expect(run(["a", "b", "c", "d", "e", "f"])).toBe(false);
  });
  it("rejects a blank seed", () => expect(run(["  "])).toBe(false));
  it("defaults newProduct to false and takes true", () => {
    const parse = (body: object) =>
      CreateRunSchema.parse({ seeds: ["a"], groupId: 36, ...body });
    expect(parse({}).newProduct).toBe(false);
    expect(parse({ newProduct: true }).newProduct).toBe(true);
  });

  it("defaults force to false and takes true", () => {
    expect(CreateRunSchema.parse({ seeds: ["a"], groupId: 36 }).force).toBe(false);
    expect(CreateRunSchema.parse({ seeds: ["a"], groupId: 36, force: true }).force).toBe(true);
  });
});

describe("KeywordSchema location", () => {
  const keyword = (extra: object) => ({
    id: 1,
    text: "thùng carton tại Hà Nội",
    source: "seed",
    status: {
      ai: "keep",
      edited: null,
      editedBy: null,
      editedAt: null,
    },
    groupId: { ai: 36, edited: null, editedBy: null, editedAt: null },
    clusterId: { ai: null, edited: null, editedBy: null, editedAt: null },
    dropReason: null,
    confidence: null,
    reason: null,
    volume: null,
    serpState: "none",
    seenIn: [],
    doubtful: false,
    ...extra,
  });

  it("takes a location with a reason", () => {
    const parsed = KeywordSchema.parse(
      keyword({
        location: {
          ai: "Hà Nội",
          aiReason: "Có 'tại Hà Nội'",
          edited: null,
          editedBy: null,
          editedAt: null,
        },
      }),
    );
    expect(parsed.location.ai).toBe("Hà Nội");
    expect(parsed.location.aiReason).toBe("Có 'tại Hà Nội'");
  });

  it("reads legacy rows without relevance and validates the new 1–5 range", () => {
    expect(KeywordSchema.parse(keyword({ location: { ai: null, edited: null, editedBy: null, editedAt: null } })).relevance).toBeUndefined();
    const location = { ai: null, edited: null, editedBy: null, editedAt: null };
    expect(KeywordSchema.safeParse(keyword({ location, relevance: 4 })).success).toBe(true);
    expect(KeywordSchema.safeParse(keyword({ location, relevance: 6 })).success).toBe(false);
  });

  it("reads a row the AI has not reached yet (aiReason null) without failing", () => {
    const untouched = { ai: "keep", aiReason: null, edited: null, editedBy: null, editedAt: null };
    const parsed = KeywordSchema.parse(
      keyword({
        status: untouched,
        groupId: { ...untouched, ai: null },
        clusterId: { ...untouched, ai: null },
        location: { ...untouched, ai: null },
      }),
    );
    expect(parsed.status.aiReason).toBeUndefined();
    expect(parsed.location.aiReason).toBeUndefined();
  });

  it("takes the two no-location states", () => {
    expect(
      KeywordSchema.parse(
        keyword({
          location: {
            ai: null,
            edited: null,
            editedBy: null,
            editedAt: null,
          },
        }),
      ).location.ai,
    ).toBe(null);
    expect(
      KeywordSchema.parse(
        keyword({
          location: {
            ai: "",
            edited: null,
            editedBy: null,
            editedAt: null,
          },
        }),
      ).location.ai,
    ).toBe("");
  });

  it("rejects a keyword without location", () => {
    expect(KeywordSchema.safeParse(keyword({})).success).toBe(false);
  });
});

describe("KeywordEditSchema location", () => {
  it("takes an empty location as no location", () => {
    expect(KeywordEditSchema.parse({ location: "" }).location).toBe("");
  });
  it("takes a location name", () => {
    expect(KeywordEditSchema.parse({ location: "Hà Nội" }).location).toBe(
      "Hà Nội",
    );
  });
  it("rejects a location longer than 100 characters", () => {
    expect(KeywordEditSchema.safeParse({ location: "x".repeat(101) }).success).toBe(
      false,
    );
  });
});

describe("CompanyInfoSchema", () => {
  it("trims lists, drops empty entries and defaults the brand", () => {
    expect(CompanyInfoSchema.parse({ competitors: [" A ", "", "  "] })).toEqual(
      {
        brand: "Hupuna",
        contact: "",
        deliveryAreas: [],
        competitors: ["A"],
        facts: "",
      },
    );
  });
});

describe("KeywordEditsSchema", () => {
  it("takes one id per edit and at most 500 edits", () => {
    expect(KeywordEditsSchema.parse({ edits: [{ id: 1, status: "drop" }] }).edits[0].id).toBe(1);
    expect(() => KeywordEditsSchema.parse({ edits: [{ status: "drop" }] })).toThrow();
    expect(() => KeywordEditsSchema.parse({ edits: Array.from({ length: 501 }, (_, i) => ({ id: i })) })).toThrow();
  });
});

describe("ClusterSchema legacy rows", () => {
  it("defaults target to null when the field is missing", () => {
    const row = {
      id: 1,
      name: { ai: "a", edited: null, editedBy: null, editedAt: null },
      headKeywordId: { ai: 1, edited: null, editedBy: null, editedAt: null },
      intent: { ai: null, edited: null, editedBy: null, editedAt: null },
      reason: "r",
      evidence: [],
      ownPosition: null,
      flagged: false,
    };
    expect(ClusterSchema.parse(row).target).toBeNull();
  });
});
