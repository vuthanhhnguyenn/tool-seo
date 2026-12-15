# Chất lượng bộ luật: bớt nhiễu, bắt đúng lỗi thật — Implementation Plan

> **Cho agent thực hiện (Codex hoặc Claude):**
> - Làm lần lượt từng task: viết test trước, chạy thấy FAIL, viết code, chạy thấy PASS.
> - Không commit trừ khi người dùng yêu cầu. Commit message không gắn tag AI.
> - Không gọi AI thật, trừ bước có ghi "cần người dùng đồng ý".

**Goal:** Cảnh báo của bộ luật phải đúng và ít.

- Bớt các cảnh báo sai hoặc vô ích, vì chúng vừa làm người dùng phiền vừa khiến AI tự sửa làm hỏng bài.
- Thêm luật bắt các lỗi thật đang lọt qua.

**Căn cứ:** bài 49 ("Carton 3 lớp hay 5 lớp: chọn loại nào cho hàng?", từ khóa `carton`, viết lúc 13:43 ngày 15/12).

> **Lưu ý:** bài 49 do writer khởi động lúc 10:18 viết, **trước** khi có code tự sửa (commit `c694944`). Vì vậy bài chưa qua bước tự sửa, cũng không bỏ câu dẫn link. Kế hoạch này nhắm vào **bản thân các luật**. Phần đó không phụ thuộc phiên bản writer.

## Đánh giá bài 49: 12 cảnh báo W

| Luật | Số lần | Đúng hay nhiễu | Vì sao |
|---|---|---|---|
| WR-50 (lặp cụm) | 6 | **Nhiễu** | Bài so sánh "carton 3 lớp" với "carton 5 lớp" thì phải nhắc hai cụm này nhiều lần. Luật còn đếm cả từ khóa chính 1 từ ("carton") trong từng đoạn và trong bảng |
| WR-65 (mật độ từ khóa 4,33%) | 1 | **Nhiễu** | Từ khóa chỉ 1 âm tiết, nằm sẵn trong "thùng carton", "carton 3 lớp". Mật độ không có nghĩa với từ khóa ngắn như vậy |
| WR-14 ("tuyệt đối") | 1 | **Nhiễu** | Câu là "hộp vừa khít tuyệt đối", một cách nói thường, không phải câu tuyệt đối hóa về sản phẩm |
| WR-68 (đoạn dài không số) | 2 | **Nhiễu** | Hai đoạn định nghĩa "Carton là gì". Định nghĩa không cần số |
| WR-03 (mục 63/140 từ) | 1 | **Đúng** | Mục "Thùng carton A1" thiếu nội dung |
| WR-49 (thiếu từ khóa phụ) | 1 | Đúng, ít giá trị | |
| WR-69 (0 link nội bộ) | 1 | Đúng | Gợi ý link chưa được nhận |

Tính ra khoảng **10/12 cảnh báo là nhiễu**.

**Các lỗi thật mà luật để lọt:**

1. **Lộ suy luận nội bộ:**
   - "Kích thước 10x10x10 của hộp carton 3 lớp không thể áp dụng cho hộp 5 lớp, vì quy cách chỉ thuộc đúng dòng sản phẩm được nêu."
   - "Các kích thước… **được liệt kê** gồm…"
   - FAQ: "Không dùng quy cách của dòng này cho dòng khác."

   Đây là quy tắc trong prompt bị viết thẳng vào bài.
2. **Heading không được trả lời:** "Thùng carton A1 phù hợp với trường hợp nào?" chỉ có định nghĩa và danh sách kích thước, không nói trường hợp nào.
3. **Câu sinh ra để gắn link:** 4 câu ("bạn có thể tham khảo cách dán thùng carton…", "đọc hướng dẫn phân biệt…"…). Một câu đứng riêng thành đoạn và có **khoảng trắng thừa ở đầu**.
4. **Bảng sai cột:** cột "Mức bảo vệ cần cân nhắc" lại ghi loại hàng.
5. **Thiếu dữ kiện cốt lõi:** bài so sánh 3 lớp và 5 lớp mà không nói loại sóng, độ dày hay sức chịu tải.
6. **FAQ lặp lại thân bài:** "Thùng A1 còn gọi là gì", "Hộp 3 lớp có những kiểu nắp nào" đều đã có trong bài.
7. **Mở bài chung chung:** "Carton giúp đóng gói và bảo vệ hàng hóa…" dán sang web nào cũng đúng.

## Kết luận về bộ luật

- Luật đo **bề mặt chữ** (đếm cụm, mật độ, có số hay không), trong khi lỗi thật là **về nghĩa**: có trả lời heading không, có lộ suy luận không, có dữ kiện không.
- **Các luật từ khóa kéo bài theo các hướng ngược nhau:**
  - WR-17 đòi từ khóa ở đầu và cuối bài;
  - WR-49 đòi đủ từ khóa phụ;
  - WR-65 phạt khi từ khóa dày;
  - WR-50 phạt khi lặp.

  Với từ khóa ngắn, các luật này không thể cùng thỏa.
- Khi tự sửa đã bật, nhiễu còn **có hại**: AI sẽ cố giảm số lần nhắc "carton" dù bài cần nhắc.

## Global Constraints

- Không đổi mức hay hành vi của G-01, WR-60, WR-61, WR-29, WR-21, G-20.
- Danh sách cụm từ để trong `apps/api/src/core/rules/config/phrases.vi.json`.
- Mỗi luật sửa hoặc thêm cần một ca báo, một ca không báo, **và một ca lấy từ chính bài 49** (cắt đoạn văn tương ứng vào test).
- Không thêm thư viện.
- Windows: pytest dùng `--basetemp`; giữ kết thúc dòng LF.

## Review Focus

1. **Bài so sánh hai loại** (từ khóa nằm trong cả hai tên loại): WR-50 và WR-65 không được báo vì nhắc tên loại.
2. **Từ khóa dài** ("túi giấy đựng quà Tết"): WR-65 và WR-50 vẫn bắt được nhồi từ khóa thật.
3. **Câu dẫn link hợp lệ nằm giữa đoạn có nội dung:** luật câu dẫn link (WR-83) không được xóa nhầm.
4. **Bảng markdown:** không bị các luật đếm cụm hoặc đếm câu tính vào.
5. **AI tự sửa:** không nhận các luật đã hạ thành "chỉ thống kê".

---

### Task 1: Báo cáo nhiễu (đo trước khi sửa)

**Files:**
- Create: `apps/api/scripts/rules-noise.ts`, thêm script `rules:noise` vào `apps/api/package.json`
- Test: `apps/api/scripts/rules-noise.spec.ts` (hoặc đặt chỗ Jest đang quét, như `batch-doctor.spec.ts`)

**Quyết định cố định:**

- **Khung script:** làm theo `apps/api/scripts/sqlite-to-mongo.ts`:
  - đọc `.env` bằng `process.loadEnvFile()` nếu có file;
  - lấy `MONGODB_URI` và `MONGODB_DB`, không in URI;
  - kết nối bằng `MongoClient`.
- **Chọn bài:** collection `writer_articles`, các bài có `draft_version_id`, sắp `updated_at` giảm dần. Bỏ bài mà `writer_versions[draft_version_id].content.generationMode === "mock"`.
- **Dựng `ArticleCheckInput` giống hệt `DraftService.check`** (`apps/writer/writer/draft_service.py` ~dòng 295), tách thành hàm thuần `inputFrom(article, draftVersion, outlineVersion): ArticleCheckInput`:
  - `draft = content.draft`;
  - `outline = forRules(outlineContent.outline)`: dùng lại `forRules` trong `rules.controller.ts`, export nó nếu đang private;
  - `facts = article.facts`;
  - `catalogText = ""` (luật nguồn bị ảnh hưởng, nhưng đây là báo cáo nhiễu nên chấp nhận và **ghi chú ở đầu báo cáo**);
  - `terms = outline.sections.map(s => s.terms ?? [])`;
  - `longTail = outlineContent.brief.keywordSet.longTail.map(k => k.keyword)`;
  - `links = content.links ?? []`;
  - `faq = content.faq ?? []` (sau Task 6);
  - `competitorTexts = []`.
  - Bản dàn ý lấy từ `writer_versions[article.outline_version_id]`.
- Chạy `runRules(articleRules, input, loadRuleConfig())`.
- In bảng: `ruleId | số bài có | tổng số lần | ví dụ quote đầu tiên`.
- Tham số `--limit 10` (mặc định 10). Chỉ đọc, không ghi gì.
- Lưu kết quả vào `reports/rules-noise-<ngày>.md`. Thư mục `reports/` đã bị git bỏ qua; nếu chưa thì thêm vào `.gitignore`.

- [ ] **Step 1: test hai hàm thuần**, chạy thấy FAIL:
  - `summarize([{articleId, findings}])` trả đúng số bài và tổng số lần mỗi `ruleId`;
  - `inputFrom(...)` với dữ liệu giả trả đúng `terms`, `longTail`, `links`.
- [ ] **Step 2:** viết script, chạy test, thấy PASS.
- [ ] **Step 3:** chạy `npm run rules:noise -w @seo/api -- --limit 10`, lưu kết quả **trước khi sửa** để so ở Task 8.

### Task 2: Luật từ khóa không còn nhiễu (WR-65, WR-50)

**Files:**
- Modify: `apps/api/src/core/rules/article/surface.rules.ts` (WR-65)
- Modify: `apps/api/src/core/rules/article/structure.rules.ts` (WR-50)
- Test: `surface.rules.spec.ts`, `structure.rules.spec.ts`

**Quyết định cố định:**

- **WR-65:** chỉ chạy khi từ khóa chính có **từ 3 âm tiết trở lên** (`words(focusKeyword).length >= 3`). Từ khóa ngắn hơn thì bỏ qua: mật độ không có nghĩa, và việc nhồi đã có WR-75 lo theo đoạn.
- **WR-50:**
  - Bỏ qua các đoạn là bảng (dòng bắt đầu bằng `|`).
  - Kiểm tra "trong một đoạn" chỉ áp cho cụm **từ 2 âm tiết trở lên**, và với từ khóa chính có dưới 3 âm tiết thì không áp.
  - Kiểm tra "lặp quá 4 lần cả bài" bỏ qua các cụm **chứa từ khóa chính**. Ví dụ "carton 3 lớp" chứa "carton", là tên loại đang so sánh.
- **Cách sửa WR-50** (`structure.rules.ts` ~dòng 278):
  - Lấy `const isTable = (p: string) => p.split('\n').every((l) => l.trim().startsWith('|'))`, bỏ qua `p` khi `isTable(p)`.
  - Lặp `kws`: bỏ qua `k` khi `words(k).length < 2`. Với `k === draft.focusKeyword`, bỏ qua khi `words(k).length < 3`.
  - Vòng "cả bài": thêm điều kiện `!containsPhrase(k, draft.focusKeyword)` (import `containsPhrase` từ `../text/normalize`).
- **Cách sửa WR-65** (`surface.rules.ts` ~dòng 348): thêm `if (kw < 3) return [];` ngay sau khi tính `kw`.
- **Registry:** sửa mô tả WR-65 và WR-50 trong `rule-registry.ts` cho đúng hành vi mới.
- **Ca từ bài 49 (đoạn bảng, đoạn "Tấm carton…", từ khóa `carton`):**
  - WR-65 không báo;
  - WR-50 không báo cho "carton", "carton 3 lớp", "carton 5 lớp".
- **Ca nhồi thật:** từ khóa `túi giấy đựng quà Tết` xuất hiện 4 lần trong một đoạn 40 từ thì WR-50 vẫn báo.

- [ ] **Step 1:** viết test, chạy thấy FAIL.
- [ ] **Step 2:** sửa luật, chạy `npx jest src/core/rules`, thấy PASS.

### Task 3: WR-14 và WR-68 bớt báo nhầm

**Files:**
- Modify: `surface.rules.ts` (WR-14), `structure.rules.ts` (WR-68)
- Modify: `phrases.vi.json` (khóa mới `superlativeIdioms`), `rule-config.ts`
- Test: các file spec tương ứng

**Quyết định cố định:**

- **WR-14:** bỏ qua khi cụm tuyệt đối nằm trong một thành ngữ thuộc `superlativeIdioms`: `vừa khít tuyệt đối`, `tuyệt đối không`, `không tuyệt đối`, `tốt nhất là nên`, `tốt nhất nên`. WR-61 (về Hupuna) **không** đổi.
- **WR-68:** bỏ qua đoạn thuộc mục có heading dạng định nghĩa (heading đã bỏ dấu chứa `la gi` hoặc `cau tao`), và đoạn đầu tiên của mở bài.
- **Cách sửa WR-68** (`structure.rules.ts` ~dòng 241). Thay `paragraphs(draft).flatMap(…)` bằng vòng theo phần:
  ```ts
  const parts = [{ heading: null as string | null, text: draft.intro }, ...draft.sections];
  return parts.flatMap(({ heading, text }, partIndex) => {
    const definition = heading !== null && /\b(la gi|cau tao)\b/.test(deaccent(heading));
    if (definition) return [];
    return text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
      .filter((_, i) => !(partIndex === 0 && i === 0))
      .flatMap((p) => /* thân kiểm tra hiện có, giữ nguyên */);
  });
  ```
  Dùng `deaccent` trong `../text/deaccent` (outline.rules.ts đang dùng). Thân kiểm tra giữ đúng như cũ (bỏ bảng, danh sách, đoạn ngắn; tìm số, chữ hoa, "ví dụ").
- **Cách sửa WR-14** (`surface.rules.ts`): trước khi báo một vị trí `idx` của cụm `p`, lấy cửa sổ `nfc(text).toLowerCase().slice(Math.max(0, idx - 20), idx + p.length + 20)`, rồi bỏ qua nếu cửa sổ chứa một phần tử của `cfg.superlativeIdioms`.

- [ ] **Step 1:** test bằng câu "Đặt hàng… thay vì chọn hộp vừa khít tuyệt đối." (WR-14 không báo) và hai đoạn "Carton là…" của bài 49 (WR-68 không báo). Chạy, thấy FAIL.
- [ ] **Step 2:** sửa, chạy, thấy PASS.

### Task 4: Bắt câu lộ suy luận và câu dẫn link

**Files:**
- Modify: `phrases.vi.json` (`sourceTalk`), `voice.rules.ts`, `rule-registry.ts`
- Modify: `apps/writer/writer/voice_cleanup.py` (bỏ khoảng trắng thừa đầu dòng văn)
- Test: `voice.rules.spec.ts`, `apps/writer/tests/test_voice_cleanup.py`

**Quyết định cố định:**

- **Thêm vào `sourceTalk` (WR-78):** `được nêu`, `được liệt kê`, `dòng sản phẩm được nêu`, `quy cách chỉ thuộc`, `quy cách của dòng này`, `theo dữ liệu`, `dữ liệu hiện có`, `chưa có dữ liệu`, `không thể áp dụng cho`.
- **Cách viết WR-83** trong `voice.rules.ts`:
  - Lặp `[draft.intro, ...draft.sections.map((s) => s.text)]`, tách đoạn bằng `/\n\s*\n/`, `trim()`.
  - Bỏ đoạn bảng hoặc danh sách (dòng đầu khớp `/^(\||[-*]\s|\d+[.)]\s)/`).
  - Lấy `sentences(p)`. Nếu đúng 1 câu và câu khớp `/\b(tham khảo|đọc thêm|xem thêm|bạn có thể đọc|bạn có thể xem)\b/iu` thì báo.
  - Dùng hàm `rule(...)` và `short(...)` sẵn có trong file. Thêm registry: tiêu đề "Không viết câu chỉ để dẫn link".
- **Luật mới WR-83 (W, AI tự sửa): câu dẫn link đứng một mình.** Đoạn chỉ có 1 câu, và câu đó chứa `tham khảo` | `đọc thêm` | `xem thêm` | `bạn có thể đọc` | `bạn có thể xem`. Quote là câu đó. Message: `Câu chỉ để dẫn link, không thêm thông tin`.
- **Thêm WR-83 vào `AUTO_FIX_DRAFT`** trong `apps/writer/writer/draft_service.py`.
- **`clean_voice`:** dòng văn (không phải bảng, không phải danh sách `-`, `*`, `1.`) có khoảng trắng ở đầu thì bỏ khoảng trắng đó.
- **Cách sửa `clean_voice`** (`apps/writer/writer/voice_cleanup.py`): trong vòng xử lý từng dòng, trước `_clean_line`, nếu `line.lstrip()` không bắt đầu bằng `|`, `-`, `*` và không khớp `^\d+[.)]\s`, thì `line = line.lstrip()`. Ghi một nhãn `"khoảng trắng đầu dòng"` vào `changes` khi có thay đổi.

- [ ] **Step 1:** test.
  - Câu bài 49 "Kích thước 10x10x10 … được nêu." thì WR-78 báo.
  - Đoạn " Nếu cần so sánh rõ hơn, bạn có thể đọc hướng dẫn…" thì WR-83 báo.
  - Câu dẫn link nằm cuối một đoạn 3 câu thì WR-83 **không** báo.
  - `clean_voice(" Nếu cần…")` trả "Nếu cần…"; `"    - đo hộp"` giữ nguyên.

  Chạy, thấy FAIL.
- [ ] **Step 2:** sửa, chạy API rules và pytest writer, thấy PASS.

### Task 5: Heading không được trả lời, mục quá mỏng

**Files:**
- Modify: `apps/writer/writer/draft_service.py` (vòng tự sửa sau khi viết)
- Modify: `apps/writer/prompts/task-section-fix.md` (nếu cần thêm hướng dẫn)
- Test: `apps/writer/tests/test_draft.py`

**Quyết định cố định:**

- **Chuyển code:** `_fix_question` và `_rewrite` đang nằm ở `EditService` (`edit_service.py` ~dòng 712 và 719). Chuyển hai hàm này sang `DraftService` (`draft_service.py`). `EditService` kế thừa `DraftService` nên vẫn dùng được; job lô (`job_service.py`) dùng `DraftService` nên cũng gọi được.
- **Chỗ gọi:** trong `DraftService.generate`, ngay sau `report = self.check(article, doc, assemble(doc, ordered, faq))` và **trước** khối `if self.refine …`, gọi hàm mới `self._fill_thin_sections(article, doc, ordered, faq, report, cached)`. Hàm trả `(ordered, report)` mới.
- **Lọc mục:** `[f for f in report["findings"] if f["ruleId"] == "WR-03" and (m := re.search(r"Mục dài (\d+) từ, dự kiến (\d+)", f["message"])) and int(m[1]) < 0.6 * int(m[2])]`. Map sang index bằng cách so `f["quote"]` với `heading_of(doc, i)`. Lấy tối đa 2 mục.
- **Câu hỏi gửi AI:** `self._fix_question(doc, part, [finding_thin])`, với `finding_thin = {"ruleId": "WR-03", "message": "<chỉ dẫn ở dưới>", "quote": heading}`.
- Sau lần chấm đầu (trước refine), các mục có WR-03 báo **thiếu** (dưới 60% `targetWords`) được viết lại **một lần** bằng luồng `section-fix` hiện có. Gửi kèm chỉ dẫn: "Mục quá ngắn và chưa trả lời heading; trả lời thẳng heading trong 2 câu đầu bằng dữ kiện có trong tài liệu; nếu tài liệu không đủ để trả lời, viết ngắn và nói rõ điều kiện chọn, không lặp định nghĩa."
- Tối đa 2 mục mỗi bài, để giữ chi phí.
- Mục thừa chữ (trên 140%) **không** tự viết lại; refine đã lo phần dài dòng.
- Bản viết lại được chấm lại. Có thêm lỗi H thì giữ bản cũ (giống `_new_blockers`).

- Bản sửa lưu thành phiên bản riêng với ghi chú `f"AI viết thêm mục mỏng: {n} mục"`, rồi refine chạy trên bản đó.
- [ ] **Step 1:** test với FakeLlm: report đầu có WR-03 "Mục dài 63 từ, dự kiến 140" cho mục 1, thì có đúng 1 lượt gọi `section-fix` cho mục 1 và bản lưu có chữ mới. Report không có WR-03 thì không có lượt gọi nào. Chạy, thấy FAIL.
- [ ] **Step 2:** viết code, chạy toàn bộ pytest writer, thấy PASS.

### Task 6: FAQ không lặp thân bài; bảng đúng cột

**Files:**
- Modify: `apps/api/src/core/rules/article/voice.rules.ts` (WR-84)
- Modify: `apps/writer/prompts/task-faq.md`, `apps/writer/prompts/task-section.md`
- Test: `voice.rules.spec.ts`, `apps/writer/tests/test_prompt_contract.py`

**Quyết định cố định:**

- **Luật mới WR-84 (W, AI tự sửa): FAQ trùng thân bài.** Một câu trả lời FAQ có **từ 50% cụm 4 âm tiết** trở lên trùng với thân bài. Quote là câu hỏi. Thêm vào `AUTO_FIX_DRAFT`.
  - **Đầu vào FAQ:** `ArticleCheckInput` (`structure.rules.ts` dòng 20) **chưa có** `faq`. Thêm `faq?: { question: string; answer: string }[]`. Trong `rules.controller.ts` (`check`, ~dòng 86), thêm `faq: req.faq` vào object `input`. Request đã có `faq` trong `ArticleCheckRequestSchema`, và writer đã gửi.
  - **Cách tính:** `const body = new Set([...grams(fullText(draft), 4)])`. Với mỗi `q`: `const own = grams(q.answer, 4)`; báo khi `own.size >= 8 && [...own].filter((g) => body.has(g)).length / own.size >= 0.5`. Dùng lại `grams` trong `voice.rules.ts`.
- **`task-faq.md`:** thêm dòng "Chỉ hỏi điều thân bài chưa trả lời; không hỏi lại tên gọi, định nghĩa hay danh sách đã có trong bài."
- **`task-section.md` (bảng):** thêm dòng "Tiêu đề cột phải khớp nội dung ô; mỗi cột một loại thông tin (cấu tạo, số đo, ứng dụng), không lặp cột khác."

- [ ] **Step 1:** test WR-84 với FAQ "Thùng carton A1 còn được gọi là thùng gì?" của bài 49 so với thân bài thì báo; một FAQ mới về bảo quản thì không báo. Test prompt chứa hai dòng mới. Chạy, thấy FAIL.
- [ ] **Step 2:** sửa, chạy, thấy PASS.

### Task 7: Bài so sánh phải có tiêu chí đo được (dàn ý)

**Files:**
- Modify: `apps/api/src/core/rules/outline/outline.rules.ts` (OL-29)
- Modify: `apps/writer/writer/outline_service.py` (`AUTO_FIX_OUTLINE` thêm `OL-29`)
- Modify: `apps/writer/prompts/task-outline.md`
- Test: `outline.rules.spec.ts`, `apps/writer/tests/test_outline.py`

**Quyết định cố định:**

- **OL-29 (W, AI tự sửa dàn ý):** mục có heading so sánh (đã bỏ dấu, chứa `khac nhau` | `so sanh` | ` hay ` | ` va ` kèm `nao`) mà `mustCover` và `terms` **không** chứa từ đo lường nào trong `measurableTerms` (khóa mới trong `phrases.vi.json`: `sóng`, `độ dày`, `mm`, `cm`, `kg`, `định lượng`, `gsm`, `micron`, `số lớp`, `chịu lực`, `tải trọng`, `kích thước`).
- Message: `Mục so sánh chưa có tiêu chí đo được (sóng, độ dày, tải trọng…)`.
- **Cách viết:** theo khuôn OL-28 trong `outline.rules.ts`: `rule('OL-29', (o, cfg) => o.sections.flatMap(...))`, dùng `deaccent` và `containsPhrase`. Kiểm từ đo lường trên `[...(s.mustCover ?? []), ...(s.terms ?? [])].join('\n')`.
- **Cấu hình:** thêm `measurableTerms: list` vào `fileSchema` (`rule-config.ts`). Thêm `OL-29` vào `AUTO_FIX_OUTLINE` (`outline_service.py` dòng 50). Thêm registry: tiêu đề "Mục so sánh có tiêu chí đo được".
- **`task-outline.md`:** "Mục so sánh phải liệt kê trong mustCover ít nhất một tiêu chí đo được lấy từ tài liệu (loại sóng, độ dày, định lượng, tải trọng)."

- [ ] **Step 1:** test bằng mục bài 49 "Carton 3 lớp và 5 lớp khác nhau thế nào?" với mustCover không có số đo thì báo; có "sóng B, sóng C" thì không. Test writer: OL-29 nằm trong lượt tự sửa dàn ý. Chạy, thấy FAIL.
- [ ] **Step 2:** sửa, chạy, thấy PASS.

### Task 8: Đo lại và thử thật

- [ ] **Step 1:** chạy toàn bộ test:
  - `cd apps/api && npx jest src/core/rules && npx tsc -p tsconfig.build.json --noEmit`
  - `cd apps/writer && uv run pytest -q -p no:cacheprovider --basetemp="$TEMP/pt-rules"`
- [ ] **Step 2:** chạy lại `npm run rules:noise -- --limit 10`, so với kết quả Task 1. Ghi số cảnh báo mỗi bài trước và sau.
- [ ] **Step 3 (cần người dùng đồng ý, tốn lượt AI):** **khởi động lại writer**, rồi viết lại bài từ khóa `carton` nhóm 36. Kiểm tra:
  - không còn câu lộ suy luận hay câu dẫn link đứng một mình;
  - mục A1 trả lời đúng heading;
  - bảng có cột số đo;
  - số cảnh báo W còn lại.
- [ ] **Step 4:** báo cáo cho người dùng (tiếng Việt): file đã đổi, kết quả test, bảng nhiễu trước và sau, kết quả bài thử, mọi chỗ làm khác kế hoạch kèm lý do.
