import { describe, expect, it } from "vitest";
import { groupCompetitorHeadings } from "./competitor-heading-groups";

describe("groupCompetitorHeadings", () => {
  it("groups levels and orders headings by SERP rank then page order", () => {
    const groups = groupCompetitorHeadings({
      pages: [
        {
          id: 1,
          url: "https://example.com/three",
          domain: "example.com",
          title: "Third",
          position: 3,
          h1: "Heading three",
          crawlError: null,
        },
        {
          id: 2,
          url: "https://example.com/one",
          domain: "example.com",
          title: "First",
          position: 1,
          h1: "Heading one",
          crawlError: null,
        },
        {
          id: 3,
          url: "https://example.com/failed",
          domain: "example.com",
          title: "Failed",
          position: 2,
          h1: "Unavailable heading",
          crawlError: "Blocked",
        },
      ],
      sections: [
        { pageId: 1, tag: "h2", text: "Second H2", position: 1 },
        { pageId: 2, tag: "h2", text: "First H2", position: 2 },
        { pageId: 2, tag: "h2", text: "Earlier H2", position: 0 },
      ],
      serpResults: [],
    });

    expect(groups.h1.map(({ text, rank }) => [text, rank])).toEqual([
      ["Heading one", 1],
      ["Heading three", 3],
    ]);
    expect(groups.h2.map(({ text, rank }) => [text, rank])).toEqual([
      ["Earlier H2", 1],
      ["First H2", 1],
      ["Second H2", 3],
    ]);
    expect(groups.h3).toEqual([]);
  });
});
