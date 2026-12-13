# Luna Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Execute task-by-task and track steps with checkboxes.

**Goal:** Hoàn thiện phase 2 cho editor: sửa lỗi markup, bố cục nhất quán, lưu an toàn, nhảy đúng finding, cho qua/hoàn tác riêng từng lỗi, và duyệt rồi xuất đúng phiên bản.

**Architecture:** Mở rộng contract shared có khả năng đọc dữ liệu cũ; Nest gắn target vào finding và Python xác minh target trước mọi thao tác lưu. Web dùng cùng target để điều hướng, tô sáng và gửi thao tác; server vẫn là nơi quyết định kết quả duyệt.

**Tech Stack:** Next.js/React/TypeScript, Zod (`@seo/shared`), NestJS rules, FastAPI/Pydantic writer, SQLite writer store, Vitest, Jest, pytest.

**Spec:** `docs/superpowers/specs/2026-12-12-writing-research-master-design.md` §Editor và xử lý lỗi, §Hợp đồng định vị và lưu, §Trình tự bàn giao Luna phase 2, §Nghiệm thu và hoàn nguyên.

## Global Constraints

- “Không ghi WordPress, thêm nhà cung cấp, mua thêm lượt hay đưa tên API lên giao diện.”
- “Không tự xuất.”
- “Không hứa lưu xong khi trình duyệt bị đóng.”
- “Không biến mọi mục onpage chưa đạt thành lỗi chặn.”
- “Chỉ cho xuất khi approved_version_id trùng draft_version_id.”
- Bố cục: “≥1160px ba cột 184px / co giãn / 304px, 880–1159px mục lục thu gọn và cột phải, dưới 880px một cột có nút mở bảng.”
- Giữ nguyên các sửa cục bộ trong `apps/web/src/app/globals.css`, `article-header.tsx`, `editor.tsx`, `use-autosave.ts`; tích hợp có chủ đích, không ghi đè diff.
- Không đổi các thao tác ngoài phase 2 (form tạo bài, prompt, pipeline, nghiên cứu từ khóa/đối thủ).

## Review Focus

- Cùng quote ở hai H2 và có ký tự ngoài BMP trước lỗi: chỉ nhảy đúng occurrence theo offset UTF‑16. Test `test_target_keeps_second_duplicate_and_utf16_offset` (Task 1).
- Finding/skip cũ không có target: một match được định vị, nhiều match cần chọn và không tự cho qua cả hai. Test `test_legacy_finding_is_ambiguous_for_duplicate_quote` (Task 1–2).
- Nội dung đổi sau khi finding/proposal được tạo: thao tác cũ trả conflict, giữ nguyên phần người dùng gõ. Test `test_stale_target_does_not_edit_or_skip_current_draft` (Task 2).
- Lỗi lưu khi chuyển tab, mở lịch sử hoặc rời trang: giữ nội dung, hiện thử lưu lại và không chuyển. Kiểm tra thủ công đường lưu lỗi (Task 4).
- Cho qua lỗi thứ hai, tải lại, hoàn tác, rồi duyệt: lỗi thứ nhất vẫn chặn; sau xử lý, chỉ phiên bản mới nhất được xuất. Test `test_duplicate_finding_skip_undo_approval_export` (Task 2); chạy xuyên UI (Task 4).

---

### Task 1: Chốt contract target và định vị tương thích

**Files:**
- Modify: `packages/shared/src/rules.schema.ts`, `packages/shared/src/writing.schema.ts`, `packages/shared/src/index.ts`
- Test: `packages/shared/src/finding-target.test.ts`, `packages/shared/src/rules.schema.test.ts`, `packages/shared/src/writing.schema.test.ts`
- Create: `apps/api/src/core/rules/article/finding-target.ts`, `apps/api/src/core/rules/article/finding-target.spec.ts`
- Modify: `apps/api/src/core/rules/rules.controller.ts`, `apps/api/src/core/rules/rules.controller.spec.ts`
- Create: `apps/writer/writer/targeting.py`, `apps/writer/tests/test_targets.py`
- Modify: `apps/writer/writer/models.py`

**Interfaces:**
- `FindingTargetSchema`: `field` ∈ `title|h1|meta|slug|intro|heading|section|faqQuestion|faqAnswer`; `index` là số thứ tự zero-based bắt buộc cho `heading`, `section`, `faqQuestion`, `faqAnswer`; `start,end` là cặp offset `[start,end)` UTF‑16 trên chuỗi gốc; `fingerprint` là SHA‑256 hex 64 ký tự của toàn chuỗi trường; `context.before/after` lưu tối đa 64 UTF‑16 code unit cạnh quote.
- `FindingSchema.target?` và `SkipSchema.target?` giữ optional để đọc report/skip cũ. Skip mới thêm `draftVersionId`; không dùng `ruleId + quote` làm identity khi target tồn tại.
- `resolveFindingTarget(doc, finding) -> {kind:"located", target} | {kind:"ambiguous", candidates} | {kind:"missing"}`. Bản Python có cùng kết quả; mọi biên Python↔JS chuyển offset UTF‑16 và xác minh lại quote, fingerprint, context.
- API `/rules/check` nhận thêm `faq` mặc định `[]`; controller gắn target khi duy nhất. Nhóm finding trùng rule/quote chỉ được ghép occurrence theo thứ tự khi số findings bằng số candidates; trường hợp khác để ambiguous.

- [ ] **Step 1: Viết test contract và resolver** cho range lệch, thiếu cặp offset, duplicate quote, emoji trước quote và trường legacy không target.
- [ ] **Step 2: Chạy test để xác nhận lỗi**

Run: `npm test -w @seo/shared -- finding-target.test.ts rules.schema.test.ts writing.schema.test.ts`
Expected: FAIL do schema/helper mới chưa có.

- [ ] **Step 3: Thêm schema và resolver** theo interface trên; Nest gắn target vào report article và Python xác minh/đổi hệ offset. Không tự chọn vị trí đầu khi có nhiều candidates.
- [ ] **Step 4: Chạy test contract**

Run: `npm test -w @seo/shared -- finding-target.test.ts rules.schema.test.ts writing.schema.test.ts`
Expected: PASS.

Run: `npm test -w @seo/api -- --runInBand src/core/rules/article/finding-target.spec.ts src/core/rules/rules.controller.spec.ts`
Expected: PASS.

Run: `uv run --directory apps/writer pytest tests/test_targets.py -q`
Expected: PASS, bao gồm offset UTF‑16 trùng với TypeScript.

### Task 2: Dùng target xuyên writer, skip, phiên bản và duyệt server

**Files:**
- Modify: `apps/writer/writer/draft_service.py`, `apps/writer/writer/edit_service.py`, `apps/writer/writer/export_service.py`, `apps/writer/writer/routes_draft.py`
- Modify: `apps/writer/tests/test_edit.py`, `apps/writer/tests/test_export.py`

**Interfaces:**
- `FindingRef = {ruleId: string|null, quote: string|null, target: FindingTarget|null, expectedVersionId: int}`; `target=null` chỉ hợp lệ cho thao tác hàng loạt hoặc dữ liệu legacy.
- Thêm `expectedVersionId` vào request thêm/xóa skip; skip lưu `{ruleId, quote, target?, draftVersionId?, reason}`. `DELETE /skips` nhận identity trong request body để xóa đúng occurrence.
- Target có mặt thì `same_finding`, `fix`, `add_skip`, `remove_skip` chỉ xử lý đúng target, không fallback tìm theo quote. Version/quote/fingerprint/context không còn khớp trả `409 STALE_FINDING`, không tạo version hay skip.
- Khi chuyển skip legacy sang draft mới, chỉ re-anchor nếu quote và context cho đúng một target; trường hợp mơ hồ giữ lịch sử skip nhưng không tính là đã bỏ qua finding hiện tại.

- [ ] **Step 1: Viết test writer** cho skip occurrence thứ hai, undo đúng occurrence, legacy skip chuyển tiếp duy nhất, target cũ không ghi và approval/export chỉ nhận phiên bản hiện hành.
- [ ] **Step 2: Chạy test để xác nhận lỗi**

Run: `uv run --directory apps/writer pytest tests/test_edit.py tests/test_export.py -q`
Expected: FAIL ở ca target-aware mới.

- [ ] **Step 3: Cập nhật check/save/fix/skip** để lưu report có target, xác minh `expectedVersionId`, so identity theo target, giữ tương thích skip cũ và hủy approval khi draft đổi.
- [ ] **Step 4: Chốt approval server**: `approve` chấm lại bằng code trên draft mới nhất, chỉ trừ skip gắn đúng target; trả `BLOCKED` khi còn H/B chưa xử lý. `export` tiếp tục yêu cầu `approvedVersionId == draftVersionId` và xuất đúng version đã duyệt.
- [ ] **Step 5: Chạy test writer**

Run: `uv run --directory apps/writer pytest tests/test_edit.py tests/test_export.py -q`
Expected: PASS, gồm `test_duplicate_finding_skip_undo_approval_export`.

### Task 3: Sửa markup, bố cục và nhảy tới đúng lỗi trong editor

**Files:**
- Modify: `apps/web/src/app/writing/[id]/_components/article-header.tsx`, `draft-editor.tsx`, `draft-section.tsx`, `rule-panel.tsx`, `section-nav.tsx`, `skip-actions.tsx`, `apps/web/src/app/globals.css`
- Create: `apps/web/src/app/writing/[id]/_utils/editor-layout.ts`, `finding-navigation.ts`, `finding-navigation.test.ts`, `editor-layout.test.ts`

**Interfaces:**
- `editorLayout(width) -> "narrow" | "medium" | "wide"`: `<880`, `880–1159`, `>=1160`. `ResizeObserver` đo vùng editor sau sidebar, đặt `data-editor-layout`; CSS chỉ đọc thuộc tính này, không duy trì breakpoint riêng.
- `finding-navigation.ts` nhận `DraftDoc + FindingDto`, trả target/candidates theo Task 1; `jumpToFinding(target)` mở section/FAQ/head, scroll, focus textarea và gọi `setSelectionRange(start,end)`. Dùng range duy nhất để tô sáng occurrence đang chọn.
- RulePanel hỗ trợ click/Enter trên finding để nhảy; ambiguous legacy hiển thị candidates kèm ngữ cảnh để người dùng chọn. `SkipActions` gửi target/version và hủy skip theo cùng identity; lỗi skip cũ lệch target hiển thị cần xem lại.

- [ ] **Step 1: Viết test tiện ích web** cho ba ngưỡng layout, duplicate quote, target missing/ambiguous và thứ tự H/B trước W.
- [ ] **Step 2: Chạy test để xác nhận lỗi**

Run: `npm test -w @seo/web -- editor-layout.test.ts finding-navigation.test.ts`
Expected: FAIL do helper chưa có.

- [ ] **Step 3: Sửa editor header** bằng cách bỏ `</div>` dư ngay trước `article-header`; không thay đổi phần header khác ngoài yêu cầu layout.
- [ ] Chỉ cố định một hàng 52–56px trên desktop ở zoom 100%. Tên H1 → title SEO → tiêu đề đã chọn → từ khóa. Lịch sử mở trực tiếp, giữ nút lỗi và duyệt. Đưa kiểu bài và thống kê vào Thiết lập, cho các bước cuộn. Portal chỉ hiện nút của tab đang xem, không hiện AI sửa khi số sửa được bằng 0. Đảm bảo trạng thái lưu vẫn đọc được khi tên dài.
- [ ] Nút lỗi, Kiểm tra và Xem ngay dùng cùng đường mở. Một hàng điểm và số từ, tiếp theo là lỗi H/B mở, W, đã cho qua, onpage và từ khóa. Giữ vị trí danh sách, đánh dấu mục lục, nút Trước/Sau. Sau lưu chỉ đổi lựa chọn nếu lỗi đã hết, không cuộn khi người dùng đang gõ. Ở màn hẹp đóng ngăn trước khi focus, không trả focus về nút mở. Kiểm Enter, giảm chuyển động và cuộn bên trong textarea dài.
- [ ] **Step 4: Nối layout và điều hướng** vào `Editor`, `DraftEditor`, `RulePanel`, `DraftSection`; giữ panel/lỗi đã chọn khi resize, đóng drawer mobile trước khi focus, giữ vị trí danh sách và tuân `prefers-reduced-motion`.
- [ ] **Step 5: Chạy test web**

Run: `npm test -w @seo/web -- editor-layout.test.ts finding-navigation.test.ts`
Expected: PASS; lỗi thứ hai ở H2 thứ hai chọn đúng span trong textarea.

### Task 4: Chặn rời editor khi chưa lưu và hoàn tất duyệt/xuất xuyên UI

**Files:**
- Modify: `apps/web/src/app/writing/[id]/_components/editor.tsx`, `article-header.tsx`, `draft-editor.tsx`, `export-tab.tsx`, `versions-drawer.tsx`, `apps/web/src/app/writing/[id]/_utils/use-autosave.ts`

**Interfaces:**
- `DraftEditor` cập nhật `versionIdRef` sau mỗi save; `prepareFindingAction() -> Promise<number|null>` flush autosave và trả version mới nhất để skip/fix gửi `expectedVersionId`.
- `Editor.openStep(3)`, `openHistory`, restore, link nội bộ và thao tác duyệt/xuất đều đợi `flushPendingAutosaves()`. Khi false/lỗi, giữ tab và văn bản hiện tại, báo trạng thái/thử lưu; cảnh báo unload không khẳng định đã lưu.
- `ExportTab` nhận `beforeApprove: () => Promise<boolean>` và callback báo `ArticleDetail` mới khi server trả BLOCKED. Editor nạp report mới, mở tab Kiểm tra và nhảy finding chặn đầu tiên; không auto-approve hoặc auto-export.

- [ ] **Step 1: Chốt checklist hồi quy UI** cho flush đang chờ/lỗi, thử lưu lại, link/back, tab, lịch sử, duyệt và export; không thêm thư viện test.
- [ ] **Step 2: Kiểm tra TypeScript trước khi chạy luồng UI**

Run: `npm run typecheck -w @seo/web`
Expected: PASS.

- [ ] **Step 3: Nối flush trước mọi chuyển trạng thái** kể trên; chuyển chỉ khi save thành công, cập nhật version ref trước khi gửi finding action.
- [ ] **Step 4: Nối phản hồi duyệt**: sau BLOCKED, đọc lại ArticleDetail và mở đúng finding; sau thành công, chỉ tải export khi approved version bằng draft version.
- [ ] **Step 5: Kiểm tra xuyên UI trong app đang chạy**

Run: `npm run dev -w @seo/api`, `npm run writer`, `npm run dev -w @seo/web` (ba terminal; cấu hình môi trường dev hiện có).
Expected: ở 360/390/768/1024/1280/1440px không mất đường mở Kiểm tra; cùng câu vi phạm ở hai H2, nhảy/cho qua occurrence hai, reload vẫn còn occurrence một chặn, hoàn tác hiện lại cả hai; sửa khi proposal đang mở vô hiệu proposal; lưu lỗi chặn chuyển tab/history/back; duyệt bị từ chối mở lỗi đúng; sau khi xử lý, duyệt và export đúng bản hiện hành.
