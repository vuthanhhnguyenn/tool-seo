import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AssistantMarkdown } from "./markdown";

describe("AssistantMarkdown", () => {
  it("renders paragraphs, bold text, and consecutive list items", () => {
    const html = renderToStaticMarkup(<AssistantMarkdown text={"Dùng **màng PE**.\n\n- Quấn hàng\n* Giữ kiện\n\nXong."} />);
    expect(html).toContain("<p>Dùng <strong>màng PE</strong>.</p>");
    expect(html).toContain("<li>Quấn hàng</li><li>Giữ kiện</li></ul>");
    expect(html).toContain("<p>Xong.</p>");
  });

  it("escapes HTML and keeps unfinished bold markers readable while streaming", () => {
    const html = renderToStaticMarkup(<AssistantMarkdown text={"**chưa xong <script>alert(1)</script>"} />);
    expect(html).toContain("**chưa xong &lt;script&gt;");
    expect(html).not.toContain("<script>");
  });
});
