# Một bài nhiều intent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Form "Bài mới" cho chọn 1 đến 3 intent và cách bố cục (chia khối theo intent hoặc trộn đều); lựa chọn đi qua dữ liệu bài, ngữ cảnh gửi AI, dàn ý (mỗi mục có intent riêng), prompt viết từng mục và bộ chấm dàn ý.

**Architecture:** Thêm `intents` (danh sách) và `intent_layout` bên cạnh `intent` cũ; `intent` luôn bằng phần tử đầu của `intents` nên mọi chỗ chưa đổi vẫn chạy. Vì người viết từng mục chỉ thấy mục của mình, mỗi mục của dàn ý có thêm trường `intent` (một trong các intent đã chọn), do bước lập dàn ý gán; prompt viết mục và mở bài đọc intent của mục thay vì intent của cả bài. Một luật code mới kiểm tra dàn ý nhất quán với bố cục; luật AI `OL-05` chấm thứ tự theo từng khối.

**Tech Stack:** FastAPI + pytest (`apps/writer`), Nest + jest (`apps/api`), zod (`packages/shared`), Next.js + vitest (`apps/web`).

**Spec:** `docs/superpowers/specs/2026-12-11-multi-intent-article-design.md`

## Global Constraints

- `intents`: 1 đến 3 phần tử, không trùng; mặc định `["commercial"]`. `intent_layout`: `"blocks"` | `"mixed"`, mặc định `"blocks"`, bỏ qua khi chỉ có một intent.
- `intent` (cũ) luôn = `intents[0]`; không đổi tên hay bỏ trường `intent` ở bất kỳ hợp đồng nào.
- `OutlineSection.intent`: tùy chọn; chỉ AI gán khi bài có từ 2 intent; khi bài một intent thì không có (bỏ khỏi JSON) và văn bản prompt, kết quả chấm không đổi.
- Bài cũ và dữ liệu cũ đọc ra `intents == [intent]`, `intent_layout == "blocks"`, mục không có `intent` hiểu là intent chính.
- Thêm cột bằng `ALTER TABLE ... ADD COLUMN` có kiểm tra tồn tại (như `style_json`, `facts`); `duplicate` chép cả hai trường mới.
- Prompt nhiều intent chỉ là thêm đoạn có điều kiện; mọi nhánh theo intent hiện có ở `planner.md`, `task-section.md`, `task-intro.md` phải đọc lại và sửa lời cho khớp (xem Task 3), không để hai câu mâu thuẫn trong cùng một prompt.
- Không thêm thư viện. Prompt ở `apps/writer/prompts/`.
- Không commit nếu người dùng chưa bảo; commit không có dòng Co-Authored-By hay tag Claude (quy tắc của người dùng).

## Review Focus

- Bài tạo trước khi có tính năng (cột mới rỗng, mục không có `intent`): mở, nhân bản, tạo dàn ý, viết mục, chấm đều không lỗi, `intents == [intent]`.
- Body `POST /writing/articles` chỉ có `intent` (client cũ): vẫn tạo được, `intents == [intent]`.
- `intents` trùng, 4 phần tử hoặc rỗng: bị từ chối với thông báo tiếng Việt, không lưu.
- Một bài hai intent, mục viết ra cho khối "so sánh" không được có câu bán hàng và ngược lại: người viết mục phải thấy `intent` của mục mình.
- Hai intent, bố cục `mixed`: không báo "đảo thứ tự", nhưng báo khi một intent đã chọn không có mục nào; bố cục `blocks`: báo khi hai mục cùng intent không liền nhau.
- Link `/writing?intent=...` kiểu cũ (một intent) vẫn điền đúng form.

---

### Task 1: Writer: lưu và trả `intents`, `intentLayout`

**Files:**
- Modify: `apps/writer/writer/models.py` (`ArticleCreate`, `ArticleDetail`, `OutlineBrief`)
- Modify: `apps/writer/writer/store.py` (cột, `JSON_COLUMNS`, `PLAIN_COLUMNS`, migration)
- Modify: `apps/writer/writer/routes_articles.py` (`create`, `duplicate` keys)
- Modify: `apps/writer/writer/views.py` (`detail`)
- Modify: `packages/shared/src/writing.schema.ts` (`ArticleCreateSchema`, `ArticleDetailSchema`)
- Test: `apps/writer/tests/test_articles.py`, `apps/writer/tests/test_store.py`, `packages/shared/src/writing.schema.test.ts`

**Interfaces:**
- Produces:
  - `models.IntentLayout = Literal["blocks", "mixed"]`
  - `ArticleCreate.intents: list[Intent] | None = None` (None = dùng `[intent]`), `ArticleCreate.intent_layout: IntentLayout = "blocks"`; validator: nếu có thì 1–3 phần tử, không trùng, message tiếng Việt; sau validate `intent` được đặt bằng `intents[0]`.
  - `ArticleDetail.intents: list[Intent]`, `ArticleDetail.intent_layout: IntentLayout` (JSON: `intents`, `intentLayout`).
  - Cột `intents_json TEXT NOT NULL DEFAULT ''` (JSON list; rỗng = `[intent]`) và `intent_layout TEXT NOT NULL DEFAULT 'blocks'`; dict bài từ store có khóa `intents` (list) và `intent_layout`.
  - `OutlineBrief.intents: list[Intent] = []`, `OutlineBrief.intent_layout: IntentLayout = "blocks"`.
  - Schema shared: `ArticleCreateSchema.intents` (tùy chọn, 1–3, không trùng), `intentLayout` (mặc định `"blocks"`); `ArticleDetailSchema.intents` (mặc định `[intent]` khi thiếu), `intentLayout`.

- [ ] **Step 1: Viết test (fail)**:
  - `POST /writing/articles` với `intents: ["commercial", "transactional"], intentLayout: "mixed"` → bài đọc lại có `intents` đúng thứ tự, `intent == "commercial"`, `intentLayout == "mixed"`.
  - Body cũ chỉ có `intent: "informational"` → `intents == ["informational"]`, `intentLayout == "blocks"`.
  - `intents` trùng, rỗng, 4 phần tử → bị từ chối (mã lỗi theo cách các lỗi validate khác của route này trả về).
  - `duplicate` giữ `intents` và `intentLayout`.
  - Store mở một DB cũ không có hai cột (tạo bảng `articles` bằng schema cũ) rồi khởi tạo `Store` → cột được thêm, bài cũ đọc ra `intents == [intent]`.
  - Shared: `ArticleCreateSchema.parse({ focusKeyword: "a", groupId: 1 })` có `intentLayout: "blocks"` và không có `intents`; `intents: ["commercial","commercial"]` bị từ chối; `ArticleDetailSchema` parse fixture cũ (không có `intents`) thành `intents == [intent]`.
- [ ] **Step 2: Chạy, thấy fail** — `python -m pytest tests/test_articles.py tests/test_store.py -q` (writer), `npx vitest run src/writing.schema` (shared).
- [ ] **Step 3: Cài theo Interfaces.** Cập nhật `packages/shared/fixtures/writing-detail.json` nếu test hợp đồng so sánh chính xác, và nơi `ArticleDetail` được dựng trong `views.detail`.
- [ ] **Step 4: Chạy lại, pass;** `npm run build` trong `packages/shared` để api/web thấy kiểu mới; `python -m pytest -q` toàn writer.

### Task 2: Writer: `intent` của từng mục, ngữ cảnh và brief

**Files:**
- Modify: `apps/writer/writer/models.py` (`OutlineSection`)
- Modify: `packages/shared/src/rules.schema.ts` (`OutlineSectionData`)
- Modify: `apps/writer/writer/context.py` (`request_data`, dòng ~50)
- Modify: `apps/writer/writer/brief.py` (dòng ~83)
- Modify: `apps/writer/writer/draft_service.py` (`_scope`, `section_packet`)
- Test: `apps/writer/tests/test_brief.py`, `tests/test_outline.py`, `tests/test_draft.py` (hoặc file test của `section_packet`)

**Interfaces:**
- Consumes: `article["intents"]`, `article["intent_layout"]` (Task 1).
- Produces:
  - `OutlineSection.intent: Intent | None = None` (thêm vào `omit_when_none`); `OutlineSectionData.intent` (`z.enum([...4 intent]).optional()`).
  - `context.intent_line(article: dict) -> str`: một intent → chuỗi y như `request_data` đang in; nhiều intent → `"<i1> + <i2>. Bố cục: chia khối theo intent"` hoặc `"... Bố cục: trộn đều"`.
  - `request_data` dùng `intent_line` ở dòng "Ý định tìm kiếm"; `brief["intents"]`, `brief["intentLayout"]` (cùng `brief["intent"]` = intent chính).
  - `section_packet` (mục thường): thêm dòng `Ý định của mục này: <intent>` chỉ khi `s.get("intent")` có và `len(brief["intents"]) > 1`; `section_packet` cho mở bài: dòng `Ý định chính của bài: <intent chính>` chỉ khi nhiều intent. `_scope` (liệt kê mục khác) nối `[intent]` sau tiêu đề mục khi có.
  - Khi một intent: `section_packet`, `_scope`, `request_data` ra đúng chuỗi cũ (test so sánh nguyên văn).

- [ ] **Step 1: Viết test (fail)**: `intent_line` cho 1 intent trả đúng chuỗi cũ; 2 intent chia khối và trộn đều trả đúng hai chuỗi trên; `request_data` chứa dòng đó; `brief` có `intents`, `intentLayout`; `section_packet` của mục có `intent: "transactional"` trong bài hai intent chứa "Ý định của mục này: transactional" và **không** chứa khi bài một intent; mục cũ không có `intent` không sinh dòng; `OutlineSection` có `intent` thì dump ra có khóa, không có thì không.
- [ ] **Step 2: Chạy, thấy fail.**
- [ ] **Step 3: Cài.**
- [ ] **Step 4: Chạy lại, pass; `python -m pytest -q`** toàn writer; shared `npx vitest run` rồi `npm run build`.

### Task 3: Writer: sửa prompt cho bài nhiều intent

**Files:**
- Modify: `apps/writer/prompts/planner.md`, `task-outline.md`, `task-section.md`, `task-intro.md`
- Test: `apps/writer/tests/test_prompts.py` (tạo nếu chưa có)

Phải đọc lại các chỗ rẽ nhánh theo intent hiện có trong bốn file này (tìm "ý định", "intent", "mua hàng", "tìm hiểu") và sửa lời, không chỉ thêm đoạn mới:

- `planner.md`: thứ tự mục theo intent, FAB cho commercial/transactional, "giá và cách đặt hàng chỉ khi transactional hoặc commercial", "lỗi thường gặp khi chọn" cho commercial. Thêm đoạn "Bài nhiều ý định": theo bố cục `chia khối`, các mục cùng intent đứng liền nhau thành một khối, khối đầu là intent chính, mỗi khối theo thứ tự chuẩn của intent đó; theo `trộn đều`, không ép thứ tự nhưng mọi intent phải có ít nhất một mục thể hiện rõ. Quy tắc "chỉ transactional/commercial mới có mục giá" áp theo từng mục: khối thuộc intent informational/so sánh không được thành mục bán hàng. Nói rõ mỗi mục phải có trường `intent` (một trong các intent đã chọn) khi bài có từ hai intent, và không thêm trường này khi chỉ một intent.
- `task-outline.md`: thêm `intent` (tùy chọn) vào mô tả JSON của mục, một câu nói khi nào điền.
- `task-section.md`: câu "Bài có ý định mua hàng… bài tìm hiểu thì không quảng cáo" đổi thành đọc `Ý định của mục này` khi có dòng đó (mua hàng: đặc điểm, ưu điểm, lợi ích; so sánh: so theo tiêu chí có số liệu, không chào hàng; tìm hiểu: không quảng cáo); khi không có dòng thì giữ nguyên cách dùng ý định của cả bài.
- `task-intro.md`: mở bài dùng ý định chính của bài; bài nhiều ý định thì mở bài nêu cả hai nhu cầu trong một đoạn ngắn, không hứa nội dung mà dàn ý không có.
- Không đụng `writer.md`, `task-refine.md`, `task-review.md`, `task-edit.md`, `task-section-fix.md` (chúng không rẽ nhánh theo intent).

- [ ] **Step 1: Viết test (fail)**: mỗi file prompt tải được qua `load_prompt` và chứa các cụm khóa mới ("chia khối", "trộn đều", "Ý định của mục này", "trường `intent`"); câu cũ "chỉ transactional" trong `planner.md` không còn ở dạng tuyệt đối mâu thuẫn (assert chứa "từng mục").
- [ ] **Step 2: Chạy, thấy fail.**
- [ ] **Step 3: Sửa bốn prompt như trên.**
- [ ] **Step 4: Chạy lại, pass.** Kiểm tra chất lượng thật nằm ở Task 6.

### Task 4: Nest: bộ chấm dàn ý theo `intents`, bố cục và `intent` của mục

**Files:**
- Modify: `packages/shared/src/rules.schema.ts` (`OutlineBriefSchema`)
- Modify: `apps/api/src/core/rules/outline/outline.type.ts` (`OutlineBrief`, mục có `intent`)
- Create hoặc modify: `apps/api/src/core/rules/outline/brief.rules.ts` (luật mới) và `apps/api/src/core/rules/management/rule-registry.ts` (đăng ký + sửa mô tả `OL-05`)
- Modify: `apps/api/src/core/rules/judge/judge.ts` (`OL-05`)
- Test: `apps/api/src/core/rules/step-rules.spec.ts` hoặc spec của `brief.rules`/judge, `packages/shared/src/*.test.ts`

**Interfaces:**
- Produces:
  - `OutlineBriefSchema.intents` (`Intent[]`, tùy chọn, mặc định `[intent]`), `intentLayout` (`"blocks"|"mixed"`, mặc định `"blocks"`); cùng hai trường trên `OutlineBrief` (TS).
  - Luật code mới ở mức W (mã trống kế tiếp trong registry, dự kiến `OL-27`), chỉ chạy khi `brief.intents.length > 1`: (a) `blocks`: các mục cùng `intent` phải liền nhau, mục không có `intent` tính là intent chính; (b) cả hai bố cục: mỗi intent đã chọn có ít nhất một mục mang nó; (c) `intent` của mục phải thuộc `brief.intents`. Thông báo tiếng Việt nêu intent và tiêu đề mục.
  - Văn bản `OL-05` trong `judge.ts` và registry: giữ nguyên câu cho một intent; thêm: với nhiều intent và `blocks` thì chấm thứ tự trong từng khối (mục gom theo `intent`, khối đầu là intent chính); với `mixed` thì không chấm thứ tự.
- Cách `brief` tới được bộ chấm AI: người làm kiểm tra chỗ `judge`/runner nhúng `brief.intent` vào câu hỏi cho AI và nhúng thêm `intents`, `intentLayout` và `intent` của từng mục ở đó.

- [ ] **Step 1: Viết test (fail)**: `OutlineBriefSchema.parse` brief cũ (chỉ `intent`) → `intents == [intent]`, `intentLayout == "blocks"`; luật mới: không báo gì khi một intent; hai intent `blocks` với mục xen kẽ (A,B,A) báo; (A,A,B) không báo; thiếu một intent báo; `intent` lạ báo; `mixed` xen kẽ không báo; câu hỏi gửi cho AI judge (nếu kiểm tra được không cần gọi AI) chứa `intents`, bố cục và `intent` từng mục.
- [ ] **Step 2: Chạy, thấy fail.**
- [ ] **Step 3: Cài; cập nhật văn bản `OL-05` và mô tả registry.**
- [ ] **Step 4: Chạy `npx jest src/core/rules`, `npx tsc --noEmit` (api) và test shared.**

### Task 5: Web: ô tick intent, bố cục, điền sẵn

**Files:**
- Modify: `apps/web/src/app/writing/_components/new-article.tsx` (state `intent`, dòng ~41 và ô chọn dòng ~150)
- Modify: `apps/web/src/app/research/[id]/_utils/pick-plan.ts` (`writingQuery`, `parseWritingQuery`, `WritingPrefill`) và `apps/web/src/app/research/[id]/_components/pick-dialog.tsx` (`sharedIntent`)
- Modify: nơi hiện intent của bài đã tạo (tìm `INTENT[` dùng `article.intent` trong `apps/web/src/app/writing/[id]/_components/`)
- Test: `apps/web/src/app/research/[id]/_utils/pick-plan.test.ts`

**Interfaces:**
- Consumes: `ArticleCreateSchema.intents`, `intentLayout` (Task 1).
- Produces:
  - `WritingPrefill.intents: Intent[]` thay `intent: Intent | null`; `writingQuery(p: { focus; secondary; groupId; intents: Intent[] })` ghi mỗi intent thành một tham số `intent`; `parseWritingQuery` đọc `getAll("intent")`, bỏ giá trị không hợp lệ và trùng, tối đa 3. Link cũ một `intent=` vẫn đọc đúng.
  - `pick-dialog.tsx`: `intents` = tất cả intent hiệu lực của các cụm của từ đã chọn (bỏ trùng, tối đa 3, theo thứ tự xuất hiện), thay `sharedIntent`.
  - Form: nhóm ô tick các intent (nhãn từ `INTENT`), ít nhất một ô phải tick, tối đa 3; từ 2 ô trở lên hiện lựa chọn "Bố cục: Chia khối theo intent / Trộn đều" (mặc định chia khối); gửi `intents` theo thứ tự tick và `intentLayout`. Phần tóm tắt bài đã tạo hiện tất cả intent.

- [ ] **Step 1: Viết test (fail)** cho `pick-plan`: khứ hồi hai intent; link cũ một `intent=commercial` ra `intents == ["commercial"]`; giá trị lạ và trùng bị bỏ; quá 3 bị cắt còn 3.
- [ ] **Step 2: Chạy, thấy fail** — `npx vitest run pick-plan` trong `apps/web`.
- [ ] **Step 3: Cài phần thuần rồi nối form và hộp xác nhận.** Cập nhật test cũ của `pick-plan` đang dùng `intent` đơn.
- [ ] **Step 4: Kiểm tra** — `npx tsc --noEmit`, `npx eslint src/app/writing src/app/research src/lib`, `npx vitest run`.

### Task 6: Chạy thử thật và rà prompt

- [ ] **Step 1:** Khởi động lại writer và API với mã mới. Mở `/writing`, tick "So sánh" (commercial) và "Mua hàng" (transactional), tạo một bài với `blocks` và một bài với `mixed`; tạo dàn ý. Đọc dàn ý thật: `blocks` có hai nhóm mục liền nhau, mỗi mục có `intent`; `mixed` có đủ ý của cả hai; luật `OL-27` và `OL-05` không báo sai.
- [ ] **Step 2:** Viết bài một bản `blocks`, đọc mục thuộc khối so sánh (không có câu chào hàng) và mục thuộc khối mua hàng (có đặc điểm, ưu điểm, lợi ích); đọc mở bài. Nếu AI không theo, sửa lời prompt ở Task 3 rồi chạy lại; ghi kết quả vào báo cáo.
- [ ] **Step 3:** Mở bài cũ (một intent): vẫn mở, tạo dàn ý được, văn bản gửi AI không đổi.
- [ ] **Step 4:** Từ nghiên cứu từ khóa tick từ ở hai cụm khác intent, "Viết bài luôn": form có sẵn hai intent được tick.
- [ ] **Step 5: Chạy toàn bộ:** `npx jest` (api), `python -m pytest -q` (writer), `npx tsc --noEmit` + `npx eslint` + `npx vitest run` (web, shared). Báo kết quả thật, kể cả lỗi.
