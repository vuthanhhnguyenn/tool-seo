# Gợi ý link nội bộ và link ngoài Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sau khi bài đã viết, nút "Gợi ý link" đề xuất link nội bộ (tới bài, trang, sản phẩm Hupuna) và link ngoài; người dùng nhận hoặc bỏ từng đề xuất; link được lưu riêng cạnh bài và chỉ ghép vào HTML khi xuất; bộ chấm có luật W về link.

**Architecture:** Link KHÔNG nằm trong văn bản mục (sẽ vướng `WR-31`, phép khớp trích dẫn và bốn prompt viết lại chữ). `DraftDoc.links` là danh sách `{sectionIndex, anchor, url, kind}` nằm trong phiên bản của bài. Nest cung cấp danh sách trang đích; writer lọc ứng viên bằng code, một lượt AI chọn đích và anchor, code kiểm từng đề xuất; web hiện danh sách đề xuất để nhận/bỏ rồi lưu qua `PUT /draft/links`. Xuất HTML chèn `[anchor](url)` vào bản sao văn bản từng mục trước khi render. Anchor bị sửa mất thì link tự rơi.

**Tech Stack:** Nest + jest (`apps/api`), FastAPI + pytest (`apps/writer`), Next.js + vitest (`apps/web`), zod (`packages/shared`).

**Spec:** `docs/superpowers/specs/2026-12-11-article-links-design.md`

## Global Constraints

- AI chỉ được chọn đích trong danh sách ứng viên do code đưa vào; mọi URL trong đề xuất phải thuộc danh sách đó, nếu không thì bỏ đề xuất.
- Anchor là cụm chữ có nguyên văn trong đúng mục đã chọn, 2 đến 8 từ, không nằm trong heading; không thuộc chữ cấm: "tại đây", "xem thêm", "click", "bấm vào đây", "link", "ở đây" (không phân biệt hoa thường, dấu).
- Mỗi URL tối đa một lần trong bài; mỗi mục tối đa 2 link; không gắn vào câu đầu tiên của mở bài; hai anchor trong cùng một mục không chứa nhau.
- Tổng mỗi lần gợi ý: 3 đến 5 link nội bộ, 0 đến 2 link ngoài. Link ngoài chỉ lấy từ `EXTERNAL_LINKS` (không có thì không đề xuất link ngoài).
- Link ngoài: dofollow (chốt 2026-12-11), xuất `target="_blank" rel="noopener"`; link nội bộ không có `target`.
- Văn bản mục không bao giờ chứa markdown link do tool chèn. `WR-31`, `paragraphs`, `fullText` không đổi.
- Link "còn hiệu lực" khi `anchor` có nguyên văn trong văn bản của đúng mục; mọi chỗ dùng link (luật, xuất, giao diện) chỉ tính link còn hiệu lực.
- Prompt để trong `apps/writer/prompts/`; output AI validate bằng pydantic, retry như các bước khác. `writer.md` giữ câu "Không link…".
- Tool không ghi gì vào WordPress. Không thêm thư viện. Luật mới mức W, không chặn duyệt.
- Không commit nếu người dùng chưa bảo; commit không có dòng Co-Authored-By hay tag Claude (quy tắc của người dùng).

## Review Focus

- Bài chưa có link nào và danh sách ứng viên rỗng (site chưa đồng bộ): nút báo "Không có trang để link", không lỗi.
- Bài có link rồi người dùng bấm "AI sửa", "Rà lại cả bài" hay biên tập: văn bản đổi, link không bị ảnh hưởng; anchor bị sửa mất thì giao diện báo và xuất bỏ link đó, không lỗi.
- Anchor xuất hiện ở hai mục, hoặc hai lần trong một mục: chỉ link lần đầu trong đúng mục được chỉ định.
- URL có `)`, dấu cách hoặc dấu tiếng Việt: HTML xuất ra đúng, không vỡ markdown.
- AI trả `targetId` không có trong danh sách hoặc anchor không có trong bài: đề xuất bị bỏ, các đề xuất còn lại vẫn đi tiếp.
- Bài đã duyệt rồi đổi link: phải duyệt lại (phiên bản mới), không xuất được bản cũ kèm link mới.
- Phiên bản cũ (không có `links`) mở, khôi phục, duyệt, xuất không lỗi.

---

### Task 1: Nest: danh sách trang đích để link

**Files:**
- Create: `apps/api/src/core/catalog/match-link-targets.ts`
- Test: `apps/api/src/core/catalog/match-link-targets.spec.ts`
- Modify: `apps/api/src/core/catalog/catalog.service.ts` (cạnh `posts()`, dòng ~176)
- Modify: `apps/api/src/core/catalog/catalog.controller.ts` (cạnh `catalog/posts`)

**Interfaces:**
- Produces:
  - `type LinkTarget = { id: string; title: string; url: string; kind: 'post' | 'page' | 'product' }` (`id` = `post:<index>` hoặc `product:<id>`)
  - `matchLinkTargets(posts: { title: string; url: string; type?: string }[], products: { id: number; name: string; url: string }[], terms: string[], limit = 20): LinkTarget[]`
  - `CatalogService.linkTargets(terms: string[]): LinkTarget[]`
  - `GET /catalog/link-targets?q=<từ 1>&q=<từ 2>` trả `LinkTarget[]`

- [ ] **Step 1: Viết test (fail)** — `matchLinkTargets`: (a) xếp hạng theo số token (bỏ dấu, không phân biệt hoa thường) của tiêu đề trùng với `terms`, trùng nhiều lên trước; (b) trang không trùng token nào bị loại; (c) bỏ URL trang chủ, `/lien-he/`, `/chinh-sach-*`, `/gioi-thieu/`; (d) trộn bài và sản phẩm, tối đa `limit`, hòa điểm thì sản phẩm trước; (e) `terms` rỗng → `[]`.
- [ ] **Step 2: Chạy, thấy fail** — `npx jest src/core/catalog/match-link-targets` trong `apps/api`.
- [ ] **Step 3: Cài `matchLinkTargets`** (dùng `tokens` như `match-posts.ts`).
- [ ] **Step 4: `CatalogService.linkTargets` và controller** — `@Query('q') q?: string | string[]` chuẩn hóa thành mảng; test controller một ca (`controller.linkTargets(['hộp carton'])` trả mảng đúng kiểu).
- [ ] **Step 5: Chạy lại, pass; `npx tsc --noEmit`.**

### Task 2: Shared và Nest: `links` trong bộ chấm, ba luật W

**Files:**
- Modify: `packages/shared/src/rules.schema.ts` (`ArticleCheckRequestSchema`), `packages/shared/src/writing.schema.ts` (`DraftDocSchema`)
- Modify: `apps/api/src/core/rules/article/article.type.ts` (kiểu input, hàm `liveLinks`)
- Modify: `apps/api/src/core/rules/article/surface.rules.ts` (3 luật), `apps/api/src/core/rules/management/rule-registry.ts` (đăng ký)
- Test: `apps/api/src/core/rules/article/surface.rules.spec.ts`, `packages/shared/src/writing.schema.test.ts`

**Interfaces:**
- Produces:
  - `DraftLinkSchema = z.object({ sectionIndex: z.number().int().min(-1), anchor: z.string().min(1), url: z.string().min(1), kind: z.enum(["internal","external"]) })`; `ArticleCheckRequestSchema.links: DraftLink[]` (mặc định `[]`); `DraftDocSchema.links` (mặc định `[]`, để bản cũ vẫn parse).
  - `liveLinks(draft: ArticleDraft, links: DraftLink[]): DraftLink[]` trong `article.type.ts`: giữ link mà `anchor` có trong văn bản mục `sectionIndex` (-1 = `intro`).
  - Luật W mới (mã trống kế tiếp trong registry, dự kiến `WR-69/70/71`): ít hơn 3 link nội bộ; một URL lặp lại; anchor thuộc danh sách chữ cấm. Chỉ tính `liveLinks`.
  - `paragraphs`, `fullText`, `WR-31`, `WR-65` không đổi.

- [ ] **Step 1: Viết test (fail)** — `liveLinks` bỏ link có anchor không còn trong mục; luật 1 báo khi 2 link nội bộ, không báo khi 3, không đếm link ngoài; luật 2 báo khi lặp URL; luật 3 báo anchor "Tại đây" (hoa/thường, dấu); luật không báo gì khi `links` rỗng nhưng luật 1 báo (bài chưa có link nào) — ghi rõ trong test rằng đây là gợi ý W; cùng một bài, có và không có `links`, cho đúng cùng kết quả ở mọi luật cũ (kể cả `WR-31`, `WR-65`); shared: `ArticleCheckRequestSchema.parse` bản không có `links` ra `[]`, `DraftDocSchema` parse nội dung cũ.
- [ ] **Step 2: Chạy, thấy fail.**
- [ ] **Step 3: Cài.**
- [ ] **Step 4: Chạy** `npx jest src/core/rules` (cả bộ phải qua), `npx tsc --noEmit`; shared `npm run build`.

### Task 3: Writer: logic thuần cho link

**Files:**
- Create: `apps/writer/writer/links.py`
- Test: `apps/writer/tests/test_links.py`

**Interfaces:**
- Produces (thuần, không gọi mạng):
  - `class Target(Camel)`: `id: str`, `title: str`, `url: str`, `kind: Literal["post","page","product","external"]`.
  - `class LinkPick(Camel)`: `section_index: int`, `anchor: str`, `target_id: str`, `reason: str`.
  - `class LinkPicks(Camel)`: `links: list[LinkPick] = Field(max_length=8)`.
  - `class DraftLink(Camel)`: `section_index: int`, `anchor: str`, `url: str`, `kind: Literal["internal","external"]`.
  - `check_picks(picks, parts: dict[int, str], targets: list[Target], existing: list[DraftLink] = [], max_internal: int = 5, max_external: int = 2) -> list[tuple[LinkPick, Target]]`: giữ đề xuất hợp lệ theo Global Constraints (tính cả link đã có `existing` vào quy tắc "mỗi URL một lần", "mỗi mục tối đa 2"), theo thứ tự đầu vào.
  - `live_links(parts: dict[int, str], links: list[dict]) -> list[dict]`: giữ link mà anchor có trong văn bản mục.
  - `apply_links(text: str, links: list[dict]) -> str`: với các link của đúng mục này, thay lần xuất hiện đầu tiên của từng anchor (không nằm trong `[...](...)` có sẵn) bằng `[anchor](url)`; URL mã hóa `(`, `)`, dấu cách thành `%28`, `%29`, `%20`; anchor không thấy thì bỏ qua. Hằng `FORBIDDEN_ANCHORS`.

- [ ] **Step 1: Viết test (fail)**:
  - `check_picks` bỏ: `target_id` không có trong `targets`; anchor không có trong mục; anchor chữ cấm ("Tại đây"); < 2 hoặc > 8 từ; URL lặp (trong đề xuất hoặc với `existing`); vượt 2 link một mục; anchor trong câu đầu tiên của mở bài (`section_index == -1`); hai anchor chứa nhau; vượt `max_internal`/`max_external`; chỉ số mục không tồn tại.
  - `live_links` bỏ link có anchor đã đổi.
  - `apply_links` chỉ link lần đầu; không lồng trong link có sẵn; đúng với dấu tiếng Việt; URL có `)` và dấu cách được mã hóa; hai link trong một mục đều được chèn; link của mục khác bị bỏ qua.
- [ ] **Step 2: Chạy, thấy fail** — `python -m pytest tests/test_links.py -q` trong `apps/writer`.
- [ ] **Step 3: Cài.** `INTRO = -1` lấy từ `writer/parts.py`.
- [ ] **Step 4: Chạy lại, pass.**

### Task 4: Writer: lưu `links` trong bản nháp

**Files:**
- Modify: `apps/writer/writer/models.py` (`DraftDoc`, `DraftLinksBody`)
- Modify: `apps/writer/writer/parts.py` (`assemble`), `apps/writer/writer/draft_service.py` (nơi gọi `assemble` khi viết lại một mục, và `check`)
- Modify: `apps/writer/writer/edit_service.py` (`save`, thêm `set_links`)
- Modify: `apps/writer/writer/routes_draft.py`
- Test: `apps/writer/tests/test_edit.py`, `tests/test_draft.py` (hoặc file test sẵn có của các hàm này)

**Interfaces:**
- Consumes: `DraftLink` (Task 3).
- Produces:
  - `DraftDoc.links: list[DraftLink] = []`.
  - `assemble(doc, parts, faq, head=None, links=None)`: `links` mặc định `[]`; nơi viết lại một mục truyền links của bản hiện tại.
  - `EditService.save`: luôn lấy `links` từ bản cũ, bỏ qua `links` client gửi.
  - `EditService.set_links(article_id: int, links: list[DraftLink], user: str) -> dict`: giữ link còn hiệu lực, lưu phiên bản mới với ghi chú `"Chọn link: N"`, chấm lại, trả `{versionId, report}` như `save`.
  - `PUT /writing/articles/{id}/draft/links` (body `{links: [...]}`) → `set_links`.
  - `DraftService.check`: thêm `"links"` (danh sách link của bản nháp) vào body gửi `/rules/check`.
  - `restore` giữ nguyên (chép cả nội dung nên mang theo `links`); bản cũ không có `links` đọc ra `[]`.

- [ ] **Step 1: Viết test (fail)**: `save` văn bản mới giữ nguyên `links`; client gửi `links` khác thì bị bỏ qua; `set_links` tạo phiên bản mới, bỏ link có anchor không có trong mục, ghi chú đúng; viết lại một mục giữ link của các mục khác; `check` gửi `links` cho `FakeBe`; phiên bản cũ không có `links` mở và `save` được.
- [ ] **Step 2: Chạy, thấy fail.**
- [ ] **Step 3: Cài.** Theo dõi chỗ nào khác dựng `DraftDoc` từ đầu (tìm `assemble(`) để chắc không làm rơi `links`.
- [ ] **Step 4: Chạy `python -m pytest -q`** toàn writer.

### Task 5: Writer: lấy ứng viên, gọi AI, gợi ý

**Files:**
- Modify: `apps/writer/writer/be_client.py` (thêm `link_targets`), `apps/writer/writer/config.py` (thêm `external_links`), `apps/writer/.env.example`
- Create: `apps/writer/prompts/task-links.md`
- Modify: `apps/writer/writer/edit_service.py` (thêm `suggest_links`), `apps/writer/writer/routes_draft.py`, `apps/writer/writer/llm.py` (khai báo tác vụ `links` trong bảng model theo tác vụ, mức `light`)
- Test: `apps/writer/tests/test_links_flow.py`, `tests/test_be_client.py`, `tests/fakes.py` (`FakeBe.link_targets`)

**Interfaces:**
- Consumes: `Target`, `LinkPicks`, `check_picks` (Task 3); `GET /catalog/link-targets` (Task 1); `DraftDoc.links` (Task 4).
- Produces:
  - `BeClient.link_targets(terms: list[str]) -> list[dict]`.
  - `Settings.external_links: list[dict]` từ `EXTERNAL_LINKS` (chuỗi JSON `[{"title","url"}]`, mặc định `[]`; JSON hỏng → `[]`).
  - `EditService.suggest_links(article_id: int) -> dict`: trả `{"suggestions": [{sectionIndex, anchor, url, title, kind, reason}], "note": str}`; không lưu gì. `note` = "Không có trang để link" khi ứng viên rỗng (không gọi LLM) hoặc "AI không thấy chỗ hợp lý để link" khi không còn đề xuất hợp lệ.
  - `POST /writing/articles/{id}/draft/links/suggest` (JSON, không stream).
- Prompt `task-links.md` nhận bài theo mục (đánh số mục, mở bài là -1), danh sách ứng viên (id, loại, tiêu đề), các link đã có; yêu cầu trả `{"links":[{"sectionIndex","anchor","targetId","reason"}]}`; anchor chép nguyên văn từ bài, 2 đến 8 từ, không dùng chữ cấm, không đặt trong câu đầu của mở bài; chỉ dùng `targetId` trong danh sách; ưu tiên ít nhất một link tới sản phẩm hoặc danh mục hợp nếu có; đúng giới hạn số lượng; mỗi `reason` một câu tiếng Việt nói vì sao trang này hữu ích cho người đọc ở đoạn đó.

- [ ] **Step 1: Viết test (fail)** với `FakeBe`/`FakeLlm`:
  - Bài 2 mục, ứng viên 3 trang, AI trả 2 đề xuất hợp lệ và 1 `targetId` lạ → đúng 2 `suggestions`, đề xuất lạ bị bỏ.
  - Ứng viên rỗng → `note == "Không có trang để link"`, không gọi LLM.
  - `link_targets` được gọi với từ khóa chính và từ phụ của bài.
  - Link ngoài chỉ xuất hiện khi `external_links` có mục; `target_id` dạng `ext:<index>`, `kind == "external"`.
  - Văn bản bài không đổi và không có phiên bản mới sau khi gợi ý.
- [ ] **Step 2: Chạy, thấy fail.**
- [ ] **Step 3: Cài.** `suggest_links` dùng `self.llm.json_call("links", load_prompt("writer", task="links"), self._cached(article, outline), question, LinkPicks, 1500)` đúng khuôn `review`, rồi `check_picks`.
- [ ] **Step 4: Chạy `python -m pytest -q`** trong `apps/writer`.

### Task 6: Xuất HTML ghép link

**Files:**
- Modify: `apps/writer/writer/export_service.py` (`TAGS`, `_clean`, `to_html`, câu chú thích "nothing carries… link")
- Test: `apps/writer/tests/test_export.py`

**Interfaces:**
- Consumes: `live_links`, `apply_links` (Task 3).
- Produces: `to_html(draft: dict, faq: list[dict], links: list[dict] = []) -> tuple[str, str]` chèn link vào bản sao văn bản của mở bài và từng mục (`sectionIndex` -1 và `i`) rồi render, không đụng FAQ; `_clean` cho phép `a` với `href` (chỉ `http`, `https`, `/`), `target`, `rel`; link ngoài có `target="_blank" rel="noopener"`, link nội bộ giữ nguyên không `target`. `export()` truyền `content.get("links", [])`.

- [ ] **Step 1: Viết test (fail)** — bài có link nội bộ ra `<a href="https://hupuna.com/hop-carton/">hộp</a>` không có `target`; link ngoài ra `target="_blank"` và `rel="noopener"`; link có anchor đã đổi không ra; `javascript:` bị bỏ; HTML chèn tay (`<a onclick>`) mất thuộc tính lạ; URL có `)` hoặc dấu cách ra đúng `href`; bài không có `links` ra đúng HTML cũ (so sánh nguyên văn với kết quả trước khi sửa).
- [ ] **Step 2: Chạy, thấy fail.**
- [ ] **Step 3: Cài** với `nh3.clean(..., tags=TAGS | {"a"}, attributes={"a": {"href", "target", "rel"}}, url_schemes={"http", "https"}, link_rel=None)`; `target`/`rel` gán theo `kind` của link (cách đơn giản nhất qua test: nh3 `set_tag_attribute_values` cho link ngoài, hoặc đánh dấu rồi thay sau làm sạch).
- [ ] **Step 4: Chạy `python -m pytest tests/test_export.py -q`.**

### Task 7: Web: gợi ý và danh sách link

**Files:**
- Modify: `apps/web/src/app/writing/[id]/_components/draft-editor.tsx` (thanh công cụ, cạnh "Rà lại cả bài")
- Create: `apps/web/src/app/writing/[id]/_components/link-panel.tsx`, `apps/web/src/app/writing/[id]/_utils/links.ts`
- Test: `apps/web/src/app/writing/[id]/_utils/links.test.ts`

**Interfaces:**
- Consumes: `POST draft/links/suggest`, `PUT draft/links` (Task 4, 5); `DraftDoc.links` (Task 2). Người làm tìm cách `draft/review` được gọi và cách phản hồi `PUT /draft` cập nhật `report` rồi dùng cùng cách cho `PUT draft/links`.
- Produces:
  - `links.ts` thuần: `isStale(link, texts): boolean` (anchor không còn trong mục), `acceptSuggestion(links, suggestion): links` (thêm, bỏ trùng URL), `removeLink(links, index): links`.
  - `LinkPanel`: nút "Gợi ý link" (trạng thái đang chạy, dòng `note` khi không có đề xuất); danh sách đề xuất (anchor, trang đích, loại nội bộ/ngoài, mục, lý do) với "Nhận" và "Bỏ" (nhận ghi qua `PUT draft/links`); danh sách "Link trong bài" với nút xóa và nhãn "anchor đã đổi, link sẽ không xuất" khi `isStale`.
  - Văn bản trong ô soạn không đổi; không render link trong ô soạn ở bản đầu.

- [ ] **Step 1: Viết test (fail)** cho `links.ts`: `isStale` đúng/sai; `acceptSuggestion` không thêm URL đã có; `removeLink` giữ thứ tự.
- [ ] **Step 2: Chạy, thấy fail** — `npx vitest run links` trong `apps/web`.
- [ ] **Step 3: Cài phần thuần rồi `LinkPanel` và nối vào `draft-editor.tsx`.**
- [ ] **Step 4: Kiểm tra** — `npx tsc --noEmit`, `npx eslint src/app/writing`, `npx vitest run`.

### Task 8: Tài liệu phạm vi và chạy thử thật

**Files:**
- Modify: `CLAUDE.md` (mục "Checklist onpage" và "Ngoài phạm vi phase 1")

- [ ] **Step 1:** Trong `CLAUDE.md`: bỏ "Internal link, backlink, anchor text, rule onpage về link" khỏi danh sách ngoài phạm vi, thay bằng một dòng mô tả gợi ý link sau khi viết (link lưu riêng cạnh bài, ghép khi xuất); sửa dòng "Không có rule về link trong phase 1" thành ba luật W mới; ghi ngày 2026-12-11 và "backlink offsite vẫn ngoài phạm vi".
- [ ] **Step 2: Chạy thử thật:** thêm `EXTERNAL_LINKS` thử vào `.env` writer (một nguồn uy tín) rồi khởi động lại writer và API; mở một bài đã viết, bấm "Gợi ý link"; đọc từng đề xuất xem anchor và trang đích có hợp ngữ cảnh; nhận 2, bỏ 1; bấm "AI sửa" một đoạn chứa anchor và xác nhận link còn, rồi sửa tay mất một anchor và xác nhận nhãn "anchor đã đổi"; duyệt và xuất HTML, kiểm tra `<a>` đúng; xác nhận luật `WR-31` không báo vì link; thử bài mà site chưa đồng bộ hoặc từ khóa lạ để thấy "Không có trang để link". Đọc lại `task-links.md` và sửa lời nếu AI chọn anchor kém.
- [ ] **Step 3: Chạy toàn bộ:** `npx jest` (api), `python -m pytest -q` (writer), `npx tsc --noEmit` + `npx eslint` + `npx vitest run` (web, shared). Báo kết quả thật, kể cả lỗi.
