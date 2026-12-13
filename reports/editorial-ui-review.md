# Independent editorial UI review · P7.1–P7.5

Reviewed December 13, 2026 in headless Chromium on `http://127.0.0.1:4180/writing/1` with the isolated fake backend identified as port 4179. The final retest covered the two patched flows at 320 px. The remaining measurements are from the earlier review, with current layout screenshots linked below. Screenshots are viewport captures at 1×. The pre-refresh baseline was missed during the sync and compile failure, so the evidence is after-only.

## Final retest at 320 px

Both fixes passed after the final sync, using the same headless fixture.

- **P7.2 WR-24 jump and return.** The click moved scrollY from 0 to 2018 and selected `[CẦN BỔ SUNG: thời gian giao hàng]` at `[165,199)` in the final section. The sticky return button was visible and hit-testable at y=152–173. Clicking it returned to scrollY 0 and restored focus to **Kiểm tra**. The header measured 54 px and the document had no horizontal overflow. [Jump](editorial-ui-review/retest-wr24-320.png) · [Return](editorial-ui-review/retest-return-320.png)
- **P7.5 Escape after Gửi.** After sending the request for the second occurrence, the fixture returned its out-of-range edit and the UI rejected it. Focus stayed inside the assistant on **Đóng**. Escape closed the assistant, restored focus and the exact selection `[197,239)` in the textarea, and kept scrollY at 838. [Focus after sending](editorial-ui-review/retest-send-focus-320.png) · [After Escape](editorial-ui-review/retest-escape-320.png)

## Fixture gaps

Additional coordinator checks on the isolated server covered the initial form at `/writing/new` across 320, 390, 768, 1024, 1366 and 1920 px. No page-level horizontal overflow occurred. The create button was in the initial viewport at each width. [Mobile form](editorial-ui-review/new-320.png) · [Desktop form](editorial-ui-review/new-1366.png). No live generation was requested. The editor served one 32×32 favicon link. Its ICO container embeds the PNG supplied by Hupuna unchanged.

The earlier `POST /draft/ai-edit` capture showed a proposal that changed the first occurrence at offset 0 and left the selected second occurrence at offset 197 intact. The final retest still rejected the fixture edit as outside the range. The earlier history check opened the drawer, but `GET /writing/articles/1/versions` returned 404 with **Fixture route not found**.

## Verified behavior

| Viewport | Available editor width | Table of contents | SEO checks | Sticky approval |
| --- | ---: | --- | --- | --- |
| 320 × 760 | 281 px | Collapsed | On demand | Visible and hit-testable |
| 390 × 760 | 351 px | Collapsed | On demand | Visible and hit-testable |
| 768 × 900 | 713 px | Collapsed | On demand | Visible and hit-testable |
| 1024 × 900 | 721 px | Collapsed | On demand | Visible and hit-testable |
| 1366 × 900 | 1063 px | Collapsed | Right rail | Visible and hit-testable |
| 1920 × 900 | 1472 px | Left rail | Right rail | Visible and hit-testable |

- **P7.1 layout and clipping.** The article header measured **54 px** high, with back, title, save state, approval, and tools in one horizontal flex row at all six widths. The final settled measurement found no page-level horizontal overflow at any width. At 320 and 390, the first quick resize pass had reported 80 and 10 px of overflow, respectively. This did not reproduce after layout settled or on a second resize to 320. At 320 the expanded tools panel fit in the editor, spanning x=12–293. Body textarea typography measured 17 px with 28.05 px line height. [320 px](editorial-ui-review/checked-320.png) · [390 px](editorial-ui-review/checked-390.png) · [1024 px](editorial-ui-review/checked-1024.png) · [1366 px](editorial-ui-review/checked-1366.png) · [768 px](editorial-ui-review/checked-768.png) · [1920 px](editorial-ui-review/checked-1920.png) · [320 px tools](editorial-ui-review/after-tools-320.png)
- **Zoom.** At a 683 × 450 CSS viewport, approximately the reflow space for 1366 × 900 at 200% desktop zoom, approval stayed visible and the header stayed a single row. Chromium’s separate 2× pinch emulation retained the desktop layout and put the right-aligned approval outside the initial visible crop. Native browser toolbar zoom was unavailable in this headless setup. [Reflow approximation](editorial-ui-review/after-zoom-reflow.png)
- **Controls and favicon.** The in-page outline opened its setup panel, the tools menu opened settings and history, Escape closed the tools menu and returned focus to its trigger, and **Duyệt và xuất** opened the review view with one blocker and the fixture’s image and alt suggestion. The review view’s return control reopened the draft. The draft exposed Google preview, two FAQ entries, link suggestions, and the **Đã lưu** state. The page declared `/favicon.ico`, which returned HTTP 200 and decoded as a 32 × 32 icon. [Article tools](editorial-ui-review/after-tools.png) · [Review view](editorial-ui-review/after-export.png)
- **P7.2 desktop.** At 1366 px, clicking WR-24 moved the page from scrollY 0 to 966, focused the final section textarea, and selected the exact placeholder at `[165,199)`. **↩ Quay lại chỗ đọc** returned to scrollY 0 and restored focus to the WR-24 button. [Desktop jump](editorial-ui-review/after-wr24.png)
- **P7.4 browser request.** Shift selection chose only the second **Đo kích thước sản phẩm trước khi chọn hộp.** The request sent `sectionIndex: 0`, `versionId: 1`, range `[197,239)`, the exact 42-character selection, and a 64-character SHA-256 hex text hash. The first occurrence starts at 0. Real Writer validation remains outside this fake-backed review.
- **P7.5 placement, preview and undo.** At 320, the actual second occurrence selection kept the assistant and all action centers inside the viewport, with the panel at x=8 and 289 px wide. At 390, a 74-character multi-line selection starting near y=139 opened the panel below the highlight at y=225, with the instruction input visible. Escape from the active textarea dismissed it and preserved the range. In a separate run, a browser-only SSE substitute changed exactly `[197,239)`. Preview showed the changed span and left the draft unchanged. **Nhận** changed only the second occurrence, preserving the prefix and suffix exactly. **Hoàn tác** restored the original textarea value. Both fake draft saves returned 200. [320 px selection](editorial-ui-review/after-selection-320.png) · [390 px multi-line selection](editorial-ui-review/after-selection-multiline-390.png) · [Preview with substituted SSE](editorial-ui-review/after-preview.png) · [Undo](editorial-ui-review/after-undo.png)

## Coverage limits

- **P7.3** article creation and late prefilling are on a different route. This fixture provides an already-written article, so generation progress at 60 seconds and failure recovery remain unverified. A loose text selector briefly activated the app’s own article-index link during an early control pass. I ended that pass, reopened the scoped URL, and used the in-page controls. I did not test the article index or create an article.
- The fixture supplied one WR-24 location, no FAQ-targeted or stale finding, and no source link. Previous/next across duplicate findings, stale and FAQ-targeted findings, the no-blocker layout, and source-link navigation remain unverified. I opened the history and export entry points without restoring a version or approving the article. I observed FAQ and link controls without deleting or generating content.
- Real Writer range validation, emoji and malformed-range server cases, IME composition, the mobile virtual keyboard, late or out-of-order streams, and save-failure recovery remain unverified. No live services were started and no source files were edited.
