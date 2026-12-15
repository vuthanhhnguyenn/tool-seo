# Hoàn thiện Viết theo lô — Implementation Plan

> **Cho agent thực hiện (Codex hoặc Claude):** Làm lần lượt từng task theo thứ tự. Mỗi task: viết test trước, chạy và thấy FAIL, viết code, chạy và thấy PASS. Các bước dùng checkbox (`- [ ]`). Không commit trừ khi người dùng yêu cầu; commit message không gắn tag AI. Không gọi provider AI thật trừ bước được ghi rõ "cần người dùng đồng ý".

**Goal:** Người dùng có thể:

- tạo lô nhiều chủ đề;
- quay lại xem các lô cũ;
- mở, so sánh và duyệt từng bài trong lô.

Bài viết theo lô phải đi qua đúng pipeline chất lượng như bài đơn: dọn văn, tự sửa, gợi ý link. Chế độ live phải bật và chạy được theo hướng dẫn.

**Architecture:**

- **Nest** (`apps/api/src/modules/writing-batches`): giữ lô, hàng đợi BullMQ, ngân sách và 2 slot gọi AI.
- **Writer** (`apps/writer/writer/job_service.py`): viết từng mục theo job.
- Kế hoạch này **không đổi kiến trúc** đó. Nó thêm:
  - trang danh sách lô;
  - giới hạn lô cấu hình được;
  - nối job writer vào các bước chất lượng của bài đơn;
  - sửa lỗi;
  - mock đủ mục;
  - hướng dẫn bật live.

**Tech Stack:**

- NestJS và TypeScript (Jest);
- Python 3.13 và FastAPI (pytest, `uv`);
- Next.js 16 và React 19 (Vitest);
- Zod (`packages/shared`);
- BullMQ, Redis, MongoDB.

**Tài liệu gốc:**

- `docs/superpowers/specs/2026-12-13-automated-editorial-review-design.md` (thiết kế P6);
- `docs/superpowers/plans/2026-12-13-08-p6-hang-doi.md` (P6 đã làm);
- `docs/superpowers/plans/2026-12-15-auto-fix-pipeline.md` (tự sửa; **phải xong trước Task 4**).

## Hiện trạng (đo ngày 15/12, chạy thử lô mock 2 chủ đề × 2 giọng)

- **Đang chạy được:** tạo lô, xem dự toán, xác nhận, trang tiến độ, hủy, chạy lại. Test API 30 và writer 24 đều qua.
- **Lỗi:** mở bài trong lô báo `outline.autoFixed: expected object, received null`. Code tự sửa đang làm dở trả `null` trong khi schema chỉ cho phép không có trường.
- **Lỗi mã hóa chữ:** `job_service.py` dòng ~291 dựng prompt refine bằng chuỗi `"[má»¥c {p.index}]"` (đúng ra là `"[mục …]"`). AI nhận nhãn hỏng ở lượt biên tập live.
- **Thiếu trang danh sách lô:** API `GET /writing-batches` đã có (50 lô gần nhất của người dùng) nhưng không có giao diện. Rời trang tiến độ là không quay lại được.
- **Nút vào khó thấy:**
  - Nút "Viết theo lô" chỉ hiện khi chế độ lô đã bật.
  - Thanh bên không có mục cho lô.
- **Giới hạn cứng:** 1–2 chủ đề × 1–2 giọng, đặt trong `writing-batch.schema.ts` (`topics.max(2)`, `voices.max(2)`, `WritingBatchRetrySchema.articleIds.max(4)`).
- **Mock chỉ viết 1 mục mỗi bài** ("1/1 mục"), nên không thử được giao diện bài có nhiều mục.
- **Job writer đi đường riêng**, không có các bước mà bài đơn đã có hoặc sắp có:
  - `clean_voice`;
  - lượt biên tập nhận cảnh báo W (`AUTO_FIX_DRAFT`);
  - `autoFixed`;
  - gợi ý link tự động.
- **Live chưa từng chạy với provider thật.** Bật live cần:
  - `WRITING_BATCH_LIVE_ENABLED` ở cả Nest lẫn writer;
  - `WRITING_BATCH_PROVIDER_ID` (writer);
  - `WRITING_BATCH_PRICING_JSON` (Nest), có provider và model khớp với writer.

## Quyết định (người dùng đã xác nhận giữ nguyên ngày 15/12)

| # | Quyết định | Giá trị đề xuất |
|---|---|---|
| Q1 | Số chủ đề tối đa mỗi lô | 10 (cấu hình qua `WRITING_BATCH_MAX_TOPICS`); giọng vẫn tối đa 2. Trần chi phí và 2 slot gọi AI vẫn giữ an toàn |
| Q2 | Gợi ý link trong lô có gọi AI không | **Không**: chỉ dùng phần khớp tiêu đề bằng code (`deterministic_picks`). Mỗi lượt gọi AI trong lô phải giữ ngân sách, nên không thêm lượt AI ngoài dự toán. Người dùng vẫn bấm "Gợi ý link" sau được |
| Q3 | Lô có tự nghiên cứu web (research mode) không | **Không** trong kế hoạch này: tốn phí riêng và chưa đối soát được |

Nếu người dùng chọn khác, đổi đúng giá trị trong task tương ứng.

## Global Constraints

- Giữ nguyên các bảo đảm của P6:
  - idempotency theo `requestId`;
  - lease và fence khi ghi;
  - giữ ngân sách trước **mọi** lượt gọi AI, đối trừ theo usage;
  - tối đa 2 slot đồng thời;
  - không tự duyệt bài;
  - không ghi WordPress.
- Không thêm thư viện. Không thêm lượt gọi AI nào ngoài các lượt đã có trong dự toán (`liveCallCount`).
- Bài đơn (`DraftService.generate`) không đổi hành vi, trừ phần tách hàm dùng chung ở Task 4.
- Chữ trên giao diện bằng tiếng Việt. Giới hạn độ dài đặt trong schema Zod.
- Windows:
  - pytest luôn chạy với `--basetemp="$TEMP/pt-batch"`;
  - giữ kết thúc dòng LF (Python thì `newline="\n"`);
  - đừng chạy `prettier --write` lên file chưa từng được format, vì nó viết lại cả file.

## Review Focus

1. **Lô lớn (10 chủ đề × 2 giọng = 20 bài):** trang tiến độ không đứng hình, gọi lại API mỗi 2 giây vẫn nhẹ, dự toán và trần đúng. Test ở Task 3.
2. **Mở bài trong lô khi trường mới vắng hoặc `null`:** không bao giờ vỡ trang. Test ở Task 1.
3. **Danh sách lô trống, lô của người khác, lô đang chạy:** hiện đúng; không lộ lô người khác. Test ở Task 2.
4. **Bước dọn văn hoặc tự sửa trong job:** không được gọi AI ngoài dự toán, không bỏ qua fence. Test ở Task 4.
5. **Chạy lại một bài lỗi trong lô lớn:** chỉ chạy bài đó, không chạy lại các bài đã xong. Test ở Task 3.

---

### Task 1: Sửa lỗi đang có

**Files:**
- Modify: `apps/writer/writer/job_service.py` (chuỗi `"[má»¥c …]"`)
- Modify: `packages/shared/src/writing.schema.ts` và schema doc dàn ý (nơi khai báo `autoFixed`)
- Modify: `apps/writer/writer/models.py` (`auto_fixed` phải nằm trong `omit_when_none` ở mọi model có field này; kiểm tra lại)
- Test: `apps/writer/tests/test_live_jobs.py`, `packages/shared/src/writing.schema.test.ts`

- [ ] **Step 1: Viết test**

  - **pytest:** dựng packet refine trong `job_service` (dùng fixture sẵn có trong `test_live_jobs.py`) rồi assert `"[mục 0]"` có trong packet và `"má»"` không có.
  - **vitest (shared):** `DraftDocSchema.parse({...draftHợpLệ, autoFixed: null})` không ném lỗi. Áp tương tự cho doc dàn ý.
  - **Toàn repo:** `git grep -n "Ã\|á»\|Ä‘" -- apps packages` không trả dòng nào trong file nguồn (`.py`, `.ts`, `.tsx`, `.md`). Viết thành một test pytest đọc các file trong `apps/writer/writer` và `apps/writer/prompts`.

- [ ] **Step 2: Chạy, thấy FAIL**

- [ ] **Step 3: Sửa**

  - Đổi chuỗi thành `f"[mục {p.index}] …"`.
  - `autoFixed` dùng `.nullish()` trong mọi schema Zod chứa nó.
  - Rà và sửa mọi chuỗi bị lỗi mã hóa khác mà test tìm ra.

- [ ] **Step 4: Chạy lại, thấy PASS**

  `uv run pytest … tests/test_live_jobs.py` và `cd packages/shared && npx vitest run`, rồi `npm run build -w @seo/shared`.

---

### Task 2: Trang danh sách lô và lối vào

**Files:**
- Create: `apps/web/src/app/writing/batches/new/page.tsx` (form tạo lô, chuyển từ `batches/page.tsx`)
- Modify: `apps/web/src/app/writing/batches/page.tsx` (danh sách)
- Create: `apps/web/src/app/writing/_components/batch-list.tsx`
- Modify: `apps/web/src/app/writing/_utils/batch-api.ts` (schema và path danh sách)
- Modify: `apps/web/src/app/_components/sidebar.tsx` (mục "Viết theo lô")
- Modify: `apps/web/src/app/writing/_components/batch-access.tsx` (`BatchEntry` trỏ tới `/writing/batches/new`)
- Modify: `apps/web/src/app/writing/_components/batch-status.tsx` (export `BatchStatusSchema` để dùng lại)
- Test: `apps/web/src/app/writing/_components/batch-list.test.tsx` (mới); cập nhật `batch-writing.test.tsx`

**Interfaces:**
- Consumes: `GET writing-batches` trả `{ batches: BatchDetail[] }`, mỗi phần tử có cùng hình dạng với `GET writing-batches/:id` (`BatchStatusSchema` trong `batch-status.tsx`).
- Produces: `WritingBatchListSchema = z.object({ batches: z.array(BatchStatusSchema) })` trong `batch-api.ts`, và `writingBatchListPath = "writing-batches"`.

**Quyết định cố định:**

- `/writing/batches` là trang danh sách:
  - Tiêu đề "Viết theo lô", nút chính "Tạo lượt mới" (tới `/writing/batches/new`).
  - Mỗi dòng gồm:
    - các từ khóa (nối bằng ", ", cắt ở 80 ký tự);
    - mode (Mock hoặc Live);
    - trạng thái (dùng nhãn `statuses` trong `batch-status.tsx`);
    - tiến độ `x/y bài cần duyệt hoặc đã duyệt`;
    - chi phí thực tế nếu là live.
    - Cả dòng là link tới `/writing/batches/<batchId>`.
  - Có lô đang chạy thì tự gọi lại API mỗi 5 giây (giống `BatchStatus`).
  - Trạng thái trống: "Chưa có lượt viết nào" kèm nút "Tạo lượt mới".
  - Dùng `DataStateBoundary` hoặc khuôn loading, empty, error có retry đang dùng ở `article-list.tsx`.
- `/writing/batches/new` hiển thị `BatchAccess` (form hiện tại). Nếu chế độ lô đang tắt, trang hiện lý do từ `capabilities` (như hiện tại), **không** ẩn trang.
- **Thanh bên:** thêm mục `{ href: "/writing/batches", label: "Viết theo lô" }` dưới "Bài viết", luôn hiện. Sửa `isActive` để `/writing/batches…` chỉ sáng mục này, không sáng "Bài viết".
- `BatchEntry` vẫn chỉ hiện khi chạy được, nhưng link tới `/writing/batches/new`.

- [ ] **Step 1: Viết test (vitest, khuôn của `batch-writing.test.tsx`)**

  - Danh sách có 2 lô (một đang chạy, một xong): hiện 2 dòng, link đúng `/writing/batches/wb_…`, có chữ "Đang viết" và "Đã hoàn tất".
  - Danh sách rỗng: hiện "Chưa có lượt viết nào" và link "Tạo lượt mới" tới `/writing/batches/new`.
  - `isActive("/writing/batches", "/writing/batches/wb_1")` là true; `isActive("/writing", "/writing/batches")` là false.

- [ ] **Step 2: Chạy, thấy FAIL**

- [ ] **Step 3: Viết code**

- [ ] **Step 4: Chạy lại**

  `cd apps/web && npx vitest run src/app/writing src/app/_components && npx tsc --noEmit -p .`, thấy PASS.

---

### Task 3: Giới hạn lô cấu hình được (Q1)

**Files:**
- Modify: `packages/shared/src/writing-batch.schema.ts`
- Modify: `apps/api/src/core/config/env.ts` (biến `WRITING_BATCH_MAX_TOPICS`, số nguyên 1–20, mặc định 10)
- Modify: `apps/api/src/modules/writing-batches/batches.service.ts` (kiểm số chủ đề theo env trong `preview` và `create`; `capabilities` trả thêm `maxTopics`)
- Modify: `apps/web/src/app/writing/_components/batch-composer.tsx`, `batch-create.tsx` (đọc `maxTopics` từ capabilities, báo khi vượt)
- Modify: `apps/web/src/app/writing/_components/batch-topics.tsx` (lô dài: lọc theo trạng thái đã có; thêm đếm ở đầu, ví dụ "12 chủ đề · 5 cần duyệt")
- Modify: `apps/api/.env.example` (thêm biến kèm chú thích)
- Test: `apps/api/src/modules/writing-batches/batches.spec.ts`, `packages/shared/src/writing-batch.schema.test.ts`, `apps/web/src/app/writing/_components/batch-writing.test.tsx`

**Quyết định cố định:**

- **Schema shared:**
  - `topics.max(20)` (trần kỹ thuật); giới hạn thật nằm ở API theo env.
  - `voices` giữ `.max(2)`.
  - `WritingBatchRetrySchema.articleIds.max(40)`.
  - `WritingBatchCapabilitiesSchema` thêm `maxTopics: z.number().int().positive().optional()`.
- **API:** `selection.topics.length > env.WRITING_BATCH_MAX_TOPICS` thì trả 422 với message `"Tối đa ${n} chủ đề mỗi lượt"`, ở cả `preview` lẫn `create`.
- **Hàng đợi:** không đổi số slot (vẫn 2). Lô lớn chỉ chạy lâu hơn.
- **`liveCallCount` và trần chi phí:** công thức hiện có đã nhân theo số chủ đề. Thêm test 10 chủ đề × 2 giọng: `estimatedCost` bằng 10 lần lô 1 chủ đề (cùng snapshot giả).

- [ ] **Step 1: Viết test**

  - **API:**
    - env `WRITING_BATCH_MAX_TOPICS=3`, preview 4 chủ đề trả 422;
    - 3 chủ đề trả 200;
    - capabilities có `maxTopics: 3`;
    - chạy lại một bài lỗi trong lô 10 chủ đề chỉ đưa đúng bài đó vào hàng đợi (assert số job được thêm là 1).
  - **Shared:** 11 chủ đề parse được; 21 chủ đề thì lỗi; 3 giọng thì lỗi.
  - **Web:** `maxTopics=3`, nhập 4 dòng từ khóa thì nút "Xem dự toán" bị khóa và có chữ "Tối đa 3 chủ đề".

- [ ] **Step 2: Chạy, thấy FAIL**

- [ ] **Step 3: Viết code; build shared**

- [ ] **Step 4: Chạy lại**

  `cd apps/api && npx jest src/modules/writing-batches`, rồi shared vitest, rồi web vitest và `tsc`, thấy PASS.

---

### Task 4: Job writer dùng chung pipeline chất lượng với bài đơn

> **Phụ thuộc:** `docs/superpowers/plans/2026-12-15-auto-fix-pipeline.md` đã xong (có `AUTO_FIX_DRAFT`, `writer/autofix.py`, `_refine(findings=…)`). Nếu chưa xong thì làm task này sau, và ghi lại trong báo cáo.

**Files:**
- Modify: `apps/writer/writer/job_service.py`
- Modify: `apps/writer/writer/draft_service.py` (chỉ tách hàm dùng chung, không đổi hành vi bài đơn)
- Modify: `apps/writer/writer/edit_service.py` (nếu cần tách phần gợi ý link chỉ dùng code)
- Test: `apps/writer/tests/test_live_jobs.py`, `apps/writer/tests/test_draft.py` (hồi quy)

**Interfaces:**
- Produces trong `draft_service.py`:
  - `refine_packet(doc: dict, parts: list[Part], findings: Sequence[dict]) -> str`: chuỗi dữ liệu mà `_refine` gửi cho AI (khối `[mục N]`, chứng cứ, và `<loi>` nếu có `findings`). `_refine` của bài đơn và nhánh `refine` của job **cùng gọi** hàm này.
  - `auto_fix_findings(report: dict) -> list[dict]`: các finding W thuộc `AUTO_FIX_DRAFT`.
- Produces trong `edit_service.py`: `deterministic_suggestions(article_id: int, external_links: str) -> dict | None`. Cùng định dạng `{"suggestions", "note", "versionId"}` như `linkSuggestions`, nhưng **chỉ** dùng `deterministic_picks` và `check_picks`, không gọi LLM.

**Quyết định cố định:**

- **Dọn văn:** khi job commit một mục (section hoặc intro), áp `clean_voice(text, keep)` lên phần chữ trước khi lưu. `keep` gồm từ khóa chính và từ khóa phụ (giống bài đơn). Số chỗ dọn cộng vào ghi chú phiên bản hoặc trường `cleaned` trong output.
- **Biên tập live:** nhánh `task == "refine"` trong `job_service` dùng `refine_packet(doc, parts, auto_fix_findings(report))`. `report` là `current["report"]`. Vẫn giữ quy tắc hiện có: bỏ qua refine nếu còn lỗi H hoặc B.
- **Áp sửa:** dùng `apply_edits` với `keep` và `protected_by_section` như bài đơn (kiểm tra nhánh refine hiện có đã dùng `apply_edits` chưa; nếu chưa thì thêm).
- **Ghi nhận:** sau khi commit refine, chấm lại (đã có), đặt `content["autoFixed"] = auto_fixed(report_trước, report_sau)`.
- **Gợi ý link (Q2):** khi bài trong lô hoàn tất (`article_complete`), gọi `deterministic_suggestions` và lưu vào `linkSuggestions` của phiên bản cuối bằng `store.set_content_field`. Không gọi AI. Lỗi thì bỏ qua, không làm hỏng job.
- **Dự toán:** không đổi `liveCallCount`, vì không có lượt AI mới.

- [ ] **Step 1: Viết test (pytest)**

  - **Job mock commit một mục** có chữ "Bạn tiến hành đo hộp." thì nội dung đã lưu là "Bạn đo hộp.".
  - **Job refine live với provider giả:**
    - report trước có `WR-76` kèm quote, thì packet gửi đi có `<loi>` và `WR-76`;
    - report có `WR-69` (không thuộc `AUTO_FIX_DRAFT`) thì `WR-69` không có trong packet.
  - **Sau khi bài trong lô hoàn tất:**
    - phiên bản cuối có `linkSuggestions` với `versionId` khớp;
    - FakeLlm **không** nhận lượt gọi `links` nào (assert task "links" không có trong `llm.asked`).
  - **Hồi quy bài đơn:** `test_draft.py` và `test_links_flow.py` vẫn qua không phải sửa.

- [ ] **Step 2: Chạy, thấy FAIL**

- [ ] **Step 3: Viết code (tách hàm dùng chung trước, rồi nối vào `job_service`)**

- [ ] **Step 4: Chạy toàn bộ pytest của writer, thấy PASS**

---

### Task 5: Mock viết đủ mục

**Files:**
- Modify: `apps/writer/writer/job_service.py` (phần tạo snapshot hoặc dàn ý mock) hoặc `apps/api/src/modules/writing-batches/batches.service.ts` (snapshot mock đang dựng ở khoảng dòng 204 với `snap_000…`). Xác định nơi dựng dàn ý mock trước khi sửa.
- Test: `apps/api/src/modules/writing-batches/batches.spec.ts` và/hoặc `apps/writer/tests/test_live_jobs.py`

**Quyết định cố định:**

- Dàn ý mock có 4 mục H2 cố định: "Là gì và dùng khi nào", "So sánh các loại", "Cách chọn", "Lưu ý khi đặt hàng". Có 2 câu FAQ.
- Mỗi mục có chữ mock 2–3 câu, ghi rõ "(nội dung thử)" ở câu đầu.
- Bài mock vẫn mang nhãn giả lập và bị chặn xuất như hiện tại. Không đổi.
- Trang tiến độ phải hiện "4/4 mục".

- [ ] **Step 1: Viết test:** tạo lô mock 1 × 1 rồi chạy hết job; `totalSections == 4`, `completedSections == 4`; bài có 2 FAQ.
- [ ] **Step 2: Chạy, thấy FAIL**
- [ ] **Step 3: Viết code**
- [ ] **Step 4: Chạy lại, thấy PASS** (API batches và writer live jobs).

---

### Task 6: Hướng dẫn và kiểm tra bật live

**Files:**
- Modify: `docs/setup.md` (mục mới "Viết theo lô")
- Modify: `apps/api/.env.example`, `apps/writer/.env.example` (chú thích rõ từng biến)
- Create: `apps/api/scripts/batch-doctor.ts` cùng script npm `batch:doctor` trong `apps/api/package.json`
- Test: `apps/api/scripts/batch-doctor.spec.ts` (hoặc đặt cạnh, theo cấu hình Jest hiện có)

**Quyết định cố định:**

- **`docs/setup.md`, mục "Viết theo lô"**, gồm:
  1. Bật mock: `WRITING_BATCH_MOCK_ENABLED=true` trong `apps/api/.env`, khởi động lại.
  2. Bật live: các biến cần đặt, kèm ví dụ **cấu trúc** `WRITING_BATCH_PRICING_JSON` với số giá để trống hoặc ghi "điền theo bảng giá nhà cung cấp". **Không** tự điền giá.
  3. Provider và model trong bảng giá phải khớp với giá trị writer trả ở `GET /internal/writing/jobs/health` (`liveProvider`, `liveModel`).
  4. Giới hạn (Q1) và hành vi khi vượt trần.
- **`npm run batch:doctor -w @seo/api`** đọc `.env` của API và gọi writer health. In từng dòng "OK" hoặc "Thiếu" cho:
  - Redis;
  - writer health;
  - cờ mock và live;
  - bảng giá hợp lệ (`readBatchPricing`);
  - provider và model khớp.

  Không in secret.

- [ ] **Step 1: Test `batch-doctor`** với env giả và writer giả: thiếu bảng giá thì in "Thiếu: bảng giá live"; provider lệch thì in "Lệch provider/model"; đủ hết thì in toàn "OK". Chạy và thấy FAIL.
- [ ] **Step 2: Viết script và tài liệu, chạy test, thấy PASS**

---

### Task 7: Kiểm tra cuối

- [ ] **Step 1: Chạy đủ bộ test**

  - API: `cd apps/api && npx jest src/modules/writing-batches src/core/rules && npx tsc -p tsconfig.build.json --noEmit`
  - writer: `cd apps/writer && uv run pytest -q -p no:cacheprovider --basetemp="$TEMP/pt-batch"`
  - shared: `cd packages/shared && npx vitest run`
  - web: `cd apps/web && npx vitest run src/app/writing src/app/_components && npx tsc --noEmit -p .`

  Lỗi có từ trước, không thuộc file đã đổi: ghi lại, không sửa.

- [ ] **Step 2: Thử tay trên trình duyệt với mock (`npm run local`)**

  - Thanh bên có "Viết theo lô". Danh sách trống thì hiện đúng.
  - Tạo lô 2 chủ đề × 2 giọng: tiến độ chạy tới "Đã hoàn tất", mỗi bài "4/4 mục".
  - Quay lại danh sách: thấy lô vừa tạo. Mở từng bài: không lỗi, thấy dòng "AI đã tự sửa…" nếu có, thấy gợi ý link nếu có.
  - Tạo lô 6 chủ đề × 1 giọng: trang tiến độ vẫn mượt.
  - Hủy giữa chừng một lô: phần đã xong giữ nguyên.

  Ghi kết quả từng mục (đạt hoặc không, kèm ảnh nếu lỗi).

- [ ] **Step 3: Thử live 1 chủ đề × 1 giọng. Cần người dùng đồng ý vì tốn tiền.**

  Chỉ làm khi người dùng đã cấu hình bảng giá và `batch:doctor` báo OK hết. Ghi lại:

  - thời gian chạy;
  - chi phí thực tế so với dự toán;
  - số finding W còn lại;
  - `autoFixed`;
  - có `linkSuggestions` không.

- [ ] **Step 4: Báo cáo cho người dùng (tiếng Việt)**

  - file đã đổi;
  - kết quả test;
  - kết quả thử tay;
  - quyết định Q1–Q3 đã dùng;
  - mọi chỗ làm khác kế hoạch kèm lý do;
  - việc còn lại (ví dụ research mode trong lô).
