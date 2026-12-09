import { describe, expect, it } from "vitest";
import { CompanyInfoSchema } from "./catalog.schema";
import { CreateRunSchema, KeywordEditSchema, KeywordEditsSchema, KeywordSchema } from "./keyword.schema";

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
