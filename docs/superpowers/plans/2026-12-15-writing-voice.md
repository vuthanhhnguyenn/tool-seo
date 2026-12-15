# Writing Voice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bài AI viết đọc giống các trang Hupuna đang top Google. Giọng bán hàng được dùng có trần, các lỗi giọng máy được bắt và dọn bằng code.

**Architecture:**

- Luật mới (mức W) nằm trong bộ RULE của Nest (`apps/api/src/core/rules`).
- Dọn văn bằng code và các sửa prompt nằm trong writer Python (`apps/writer`).
- Một script đo so ba bài: bài cũ, bài viết lại và bài hộp carton.

**Tech Stack:** NestJS và TypeScript (Jest), Python 3.13 và FastAPI (pytest), Zod trong `packages/shared`.

**Spec:** `docs/superpowers/specs/2026-12-15-writing-voice-design.md`

## Global Constraints

- Không thêm thư viện npm hay Python.
- Mọi luật mới ở mức W. G-01, WR-60, WR-61, WR-29, WR-21 và G-20 giữ nguyên mức và hành vi.
- Trần giọng bán hàng: **4 lần mỗi 1.000 từ**.
- Không xóa hoặc đổi `[CẦN BỔ SUNG: …]`; không thêm số, quy cách hay chuyện riêng Hupuna.
- Dữ liệu cụm từ để trong `phrases.vi.json` hoặc `apps/writer/prompts/*.json`, không viết cứng rải rác trong code.
- Message của luật viết bằng tiếng Việt, theo giọng các luật hiện có.
- Commit chỉ khi người dùng đồng ý. Commit message không gắn tag Claude.

## Review Focus

1. **Bài ngắn** (dưới 300 từ, hoặc mục dưới 5 câu): WR-74, WR-75, WR-77 không được báo. Thêm test ở Task 1 và Task 2.
2. **Bảng markdown và `[CẦN BỔ SUNG: …]`:** dòng bắt đầu bằng `|` và nội dung trong ngoặc không bị `clean_voice` đổi, cũng không bị WR-76 hay WR-77 tính câu. Thêm test ở Task 2 và Task 3.
3. **Cụm bán hàng nói về Hupuna:** "Hupuna là đơn vị hàng đầu" vẫn bị WR-61 (H) chặn khi ô thông tin không có. Thêm test ở Task 1.
4. **Xuất HTML có link:** dọn văn lúc xuất không được làm lệch vị trí anchor. Lúc xuất chỉ xóa ký tự vô hình trên HTML đã dựng, không thay cụm. Thêm test ở Task 3.
5. **Ghi đè cụm từ trong Mongo** (`getRuntimePhraseOverrides`): nếu đang ghi đè `banned` hoặc `structures`, các cụm đã chuyển sang `salesPhrases` vẫn bị bắt. Kiểm tra và báo cáo ở Task 1, không tự xóa.

---

### Task 1: Nhóm `salesPhrases` và luật mật độ WR-74

**Files:**
- Modify: `apps/api/src/core/rules/config/phrases.vi.json`
- Modify: `apps/api/src/core/rules/config/rule-config.ts` (`fileSchema`)
- Modify: `apps/api/src/core/rules/article/surface.rules.ts` (WR-05, WR-10, WR-14, thêm WR-74)
- Modify: `apps/api/src/core/rules/management/rule-registry.ts` (mục WR-74, `PHRASE_GROUP_META`)
- Test: `apps/api/src/core/rules/article/surface.rules.spec.ts`, `apps/api/src/core/rules/article/source.rules.spec.ts`

**Interfaces:**
- Produces: `RuleConfig.salesPhrases: string[]`, luật `WR-74`.

**Quyết định cố định:**

`salesPhrases` gồm: `đặc biệt`, `không chỉ`, `không những`, `vượt trội`, `mang đến`, `tối ưu`, `tối ưu hóa`, `nâng tầm`, `hàng đầu`, `tốt nhất`, `hoàn hảo`, `đáp ứng mọi nhu cầu`, `giải pháp tối ưu`, `chất lượng cao`, `sở hữu`.

Chuyển danh sách:

- Xóa khỏi `banned`: `vượt trội`, `mang đến`, `tối ưu hóa`, `nâng tầm`, `đáp ứng mọi nhu cầu`, `giải pháp tối ưu`.
- Xóa khỏi `structures`: `sở hữu`.
- `superlatives` **giữ nguyên**, vì WR-61 đọc danh sách này.
- `connectors` giữ nguyên, WR-34 chỉ xét từ mở câu.
- "quý khách" **không** cho dùng: WR-16 vẫn bắt, giọng bài vẫn gọi "bạn". Đây là quyết định của người lập kế hoạch, báo lại người dùng.

Hành vi các luật:

- **WR-14:** bỏ qua cụm có trong `salesPhrases`.
- **WR-10:** chỉ đếm các cụm `contrasts` không có trong `salesPhrases`, vẫn báo khi quá 2.
- **WR-05:** câu đầu tiên của câu cuối mở bài (`draft.intro`) được miễn. Mọi lần khác vẫn báo.
- **WR-74:** `hits` là mọi vị trí `findPhrase(text, p)` với `p` thuộc `salesPhrases`, sắp tăng dần; `words = words(text).length`. Báo khi `words >= 300 && hits.length * 1000 / words > 4`. Quote là `quoteAt(text, hits[Math.floor(4 * words / 1000)])`. Message: `Giọng bán hàng dày: ${n} lần/1.000 từ, tối đa 4`, với `n` làm tròn 1 chữ số.

- [ ] **Step 1: Thêm test vào `cases` của `surface.rules.spec.ts`**

```ts
['WR-74', 'Màng PE vượt trội, chất lượng cao, mang đến độ bền tốt nhất. '.repeat(40), true],
['WR-74', ('Màng PE dày 17 µm, khổ 50 cm. '.repeat(60)) + 'Loại này vượt trội về độ dai.', false],
['WR-74', 'Màng vượt trội, chất lượng cao, tốt nhất, hoàn hảo.', false], // dưới 300 từ
['WR-14', 'Đây là loại màng tốt nhất.', false], // đã chuyển sang mật độ
['WR-10', 'Màng không chỉ dai mà còn trong. Nó không những rẻ mà còn bền. Lõi không chỉ chắc mà còn nhẹ.', false],
['WR-05', { draft: { intro: 'Màng PE quấn tay dày 17 µm.\n\nBài viết dưới đây, Hupuna đi qua cách chọn màng.' } }, false],
['WR-05', 'Bài viết dưới đây, Hupuna đi qua cách chọn màng.', true], // ở thân bài
```

Sửa hai ca WR-14 và WR-10 cũ đang mong `true` cho đúng hành vi mới. Thêm vào `source.rules.spec.ts`:

```ts
['WR-61', { draft: { sections: [{ heading: 'A', level: 2, text: 'Hupuna là đơn vị hàng đầu về màng PE.' }] }, facts: '' }, true]
```

Viết theo cấu trúc `cases` của file đó.

- [ ] **Step 2: Chạy và xác nhận thất bại**

Run: `npm test -w @seo/api -- surface.rules source.rules`
Expected: FAIL ở các ca WR-74, WR-14, WR-10, WR-05 mới.

- [ ] **Step 3: Sửa `phrases.vi.json` và `fileSchema` như phần "Quyết định cố định"**

- [ ] **Step 4: Sửa WR-05, WR-10, WR-14, thêm WR-74 vào `surfaceRules`; thêm mục WR-74 vào registry và `salesPhrases` vào `PHRASE_GROUP_META`**

Mục WR-74 trong registry:

- title: `Giọng bán hàng không quá dày`
- description: `Chỉ cảnh báo: các cụm bán hàng (vượt trội, mang đến, chất lượng cao…) quá 4 lần mỗi 1.000 từ.`

Mục `salesPhrases` trong `PHRASE_GROUP_META`:

- label: `Cụm bán hàng (giới hạn mật độ)`
- description: `Được dùng như trang top của Hupuna, tối đa 4 lần mỗi 1.000 từ.`

- [ ] **Step 5: Chạy toàn bộ test của API**

Run: `npm test -w @seo/api`
Expected: PASS. Sửa các spec khác chỉ khi chúng đếm số luật hoặc số nhóm cụm.

- [ ] **Step 6: Kiểm tra ghi đè cụm từ trong Mongo (không sửa gì)**

Liệt kê các khóa đang bị ghi đè bằng một script tạm trong scratchpad, dùng lại `getRuntimePhraseOverrides` hoặc đọc thẳng collection quản lý cụm. Nếu `banned` hoặc `structures` bị ghi đè, ghi lại để báo người dùng.

- [ ] **Step 7: Commit (nếu người dùng đã cho phép)**

`git commit -m "feat(rules): allow sales phrases up to 4 per 1000 words (WR-74)"`

---

### Task 2: Luật giọng WR-75, WR-76, WR-77, WR-78

**Files:**
- Create: `apps/api/src/core/rules/article/voice.rules.ts`
- Create: `apps/api/src/core/rules/article/voice.rules.spec.ts`
- Modify: `apps/api/src/core/rules/rule-sets.ts` (thêm `...voiceRules` vào `articleRules`)
- Modify: `phrases.vi.json`, `rule-config.ts` (khóa mới `sourceTalk`)
- Modify: `rule-registry.ts` (bốn mục luật và nhóm `sourceTalk`)

**Interfaces:**
- Consumes: `paragraphs`, `fullText` từ `article.type.ts`; `words`, `sentences`, `findPhrase`, `nfc` từ `text/normalize.ts`.
- Produces: `export const voiceRules: Rule<ArticleCheckInput>[]`.

**Quyết định cố định:**

Câu tính cho WR-76 và WR-77 là `sentences()` của văn bản mục, sau khi bỏ dòng bắt đầu bằng `|` và bỏ đoạn `[CẦN BỔ SUNG: …]`.

**WR-75 (lặp cụm).** Chỉ xét khi `paragraphs(draft).length >= 6`. Báo hai trường hợp:

- (a) Từ khóa chính xuất hiện nguyên văn (`findPhrase`) ở **hơn 50%** số đoạn. Message: `Từ khóa chính lặp ở ${k}/${n} đoạn; từ câu thứ hai dùng tên ngắn`.
- (b) Có cụm 4 hoặc 5 từ (chữ thường, NFC) xuất hiện ở **hơn 40%** số đoạn và không nằm trong từ khóa chính hay từ khóa phụ (`draft.secondary`). Báo cụm có nhiều đoạn nhất, một finding. Message: `Cụm "${cụm}" lặp ở ${k}/${n} đoạn`.

**WR-76 (đuôi câu treo).** Câu khớp `/,\s*(?:từ đó\s+)?(?:giúp|nhằm|góp phần)\s[^,]*[.!?]?$/u`. Báo khi số câu khớp × 1000 / số từ toàn bài > 2 và bài có từ 300 từ. Quote là câu khớp thứ 3. Message: `Đuôi câu treo ", giúp/nhằm…" dùng ${n} lần`.

**WR-77 (nhịp đều).** Với mỗi mục có `>= 5` câu: gọi `lens` là số từ mỗi câu. Báo khi độ lệch chuẩn tổng thể của `lens` `< 4` **hoặc** không có câu nào `<= 10` từ. Mỗi mục một finding, quote là heading. Message: `Nhịp câu đều trong mục "${heading}": xen câu ngắn với câu dài`.

**WR-78 (kể chuyện nguồn).** Danh sách mới `sourceTalk`: `một tài liệu ghi`, `tài liệu khác ghi`, `tài liệu khác`, `chưa được xác nhận`, `chưa thống nhất`, `không xác nhận`, `theo nguồn`, `nguồn tham khảo ghi`. Mỗi cụm báo lần đầu gặp, theo khuôn `phraseRule`. Message: `Kể chuyện nguồn với người đọc: "${p}"; ghi [CẦN BỔ SUNG] thay vì giải thích nguồn`.

- [ ] **Step 1: Viết `voice.rules.spec.ts` theo khuôn `cases` của `surface.rules.spec.ts`**

Mỗi luật có một ca báo và một ca không báo. Thêm các ca:

- WR-75: 6 đoạn đều có "túi giấy đựng quà Tết" thì `true`; 6 đoạn, cụm chỉ ở đoạn 1 thì `false`; 3 đoạn đều có cụm thì `false` (dưới 6 đoạn).
- WR-76: `'Chọn túi dày, giúp quà chắc hơn. '` lặp 3 lần trong bài 300+ từ thì `true`; một lần thì `false`.
- WR-77: một mục 6 câu đều 14–16 từ thì `true`; mục 6 câu xen câu 5 từ và câu 18 từ thì `false`; mục có bảng `| a | b |` 6 dòng cộng 2 câu thì `false`.
- WR-78: `'Một tài liệu ghi 210 gsm.'` thì `true`; câu chứa `[CẦN BỔ SUNG: định lượng giấy]` thì `false`.

- [ ] **Step 2: Chạy và xác nhận thất bại**

Run: `npm test -w @seo/api -- voice.rules`
Expected: FAIL, "Cannot find module './voice.rules'".

- [ ] **Step 3: Viết `voice.rules.ts`, thêm `sourceTalk` vào JSON và schema, nối vào `articleRules`, thêm registry**

Tiêu đề registry:

- WR-75: `Không lặp cụm từ khắp bài`
- WR-76: `Không treo đuôi câu bằng "giúp/nhằm"`
- WR-77: `Nhịp câu có ngắn có dài`
- WR-78: `Không kể chuyện nguồn với người đọc`

Mỗi mô tả bắt đầu bằng `Chỉ cảnh báo:` và nêu ngưỡng ở trên.

- [ ] **Step 4: Chạy toàn bộ test của API và kiểm tra kiểu**

Run: `npm test -w @seo/api && npx tsc -p apps/api/tsconfig.build.json --noEmit`
Expected: PASS, 0 lỗi.

- [ ] **Step 5: Commit (nếu được phép)**

`git commit -m "feat(rules): add voice warnings WR-75 to WR-78"`

---

### Task 3: Dọn văn bằng code trong writer

**Files:**
- Create: `apps/writer/writer/voice_cleanup.py`
- Create: `apps/writer/prompts/voice-replacements.json`
- Create: `apps/writer/tests/test_voice_cleanup.py`
- Modify: `apps/writer/writer/draft_service.py` (trước dòng `yield event("status", {"message": "Đang chấm rule"})` trong luồng viết)
- Modify: `apps/writer/writer/export_service.py` (`to_html`)

**Interfaces:**
- Produces:
  - `clean_voice(text: str) -> tuple[str, list[str]]`: trả văn bản đã dọn và danh sách nhãn thay đổi.
  - `strip_invisible(text: str) -> str`.

**Quyết định cố định:**

`strip_invisible`:

- Xóa U+00AD, U+200B, U+200E, U+200F, U+202A–U+202E, U+2060–U+2064, U+2066–U+2069, U+FEFF.
- Đổi U+00A0 và U+2000–U+200A thành khoảng trắng thường.
- Không đụng U+200D (ZWJ) khi nó nằm giữa hai emoji.

`voice-replacements.json` là mảng `{"pattern": regex, "replacement": str, "label": str}`, áp theo thứ tự, không phân biệt hoa thường, giữ hoa chữ đầu như bản gốc. Các dòng ban đầu:

- `tiến hành việc ` → `""`
- `thực hiện việc ` → `""`
- `\s*một cách hiệu quả` → `""`
- `trong quá trình sử dụng` → `khi dùng`
- `tiến hành (đo|kiểm tra|đóng gói|đóng|dán|quấn|gấp|in)\b` → `\1`

`clean_voice`:

- Chạy `strip_invisible` trước, rồi đến bảng thay.
- Bỏ qua dòng bắt đầu bằng `|` và mọi đoạn trong `[CẦN BỔ SUNG: …]`.
- Gộp hai khoảng trắng liền nhau còn một.

Móc vào luồng:

- **Luồng viết:** với mỗi `Part` trong `parts`, gán `part.text` bằng kết quả `clean_voice`. Gộp mọi nhãn; nếu có thay đổi, ghi chú phiên bản là `f"AI viết bài · dọn văn {n} chỗ"`.
- **`to_html`:** chỉ gọi `strip_invisible` trên chuỗi HTML cuối cùng, sau khi đã ghép link. Không gọi `clean_voice`.

- [ ] **Step 1: Viết test**

```python
def test_replaces_bureaucratic_phrases():
    text, changes = clean_voice("Bạn tiến hành đo hộp một cách hiệu quả.")
    assert text == "Bạn đo hộp."
    assert len(changes) == 2

def test_keeps_tables_and_placeholders():
    raw = "| tiến hành đo | x |\n[CẦN BỔ SUNG: tiến hành việc đo]"
    assert clean_voice(raw) == (raw, [])

def test_strips_invisible_but_keeps_emoji_join():
    assert strip_invisible("hộp​ carton x") == "hộp carton x"
    assert strip_invisible("👨‍👩") == "👨‍👩"

def test_capital_kept():
    assert clean_voice("Tiến hành đo thùng.")[0] == "Đo thùng."
```

Thêm vào `tests/test_export.py` một ca: bản nháp có link nội bộ và một U+200B nằm trước anchor. HTML xuất vẫn có `<a href=…>` đúng anchor và không còn U+200B. Thêm vào `tests/test_draft.py` một ca: FakeLlm trả mục có "tiến hành đo", bản nháp đã lưu chứa "đo" và ghi chú phiên bản có "dọn văn 1 chỗ".

- [ ] **Step 2: Chạy và xác nhận thất bại**

Run: `cd apps/writer && uv run pytest tests/test_voice_cleanup.py -q`
Expected: FAIL, "No module named writer.voice_cleanup".

- [ ] **Step 3: Viết `voice_cleanup.py` và JSON; móc vào `draft_service.py` và `export_service.py`**

- [ ] **Step 4: Chạy toàn bộ test của writer**

Run: `cd apps/writer && uv run pytest -q`
Expected: PASS.

- [ ] **Step 5: Commit (nếu được phép)**

`git commit -m "feat(writer): clean bureaucratic phrases and invisible characters"`

---

### Task 4: Prompt và loại sửa `giong_van`

**Files:**
- Modify: `apps/writer/prompts/writer.md`, `apps/writer/prompts/task-intro.md`, `apps/writer/prompts/task-refine.md`
- Modify: `apps/writer/writer/models.py:507` (thêm `"giong_van"` vào Literal)
- Modify: `apps/writer/writer/edit_service.py:33` (nhãn `"giong_van": "Giọng văn"`)
- Modify: `packages/shared/src/writing.schema.ts:314` (thêm `"giong_van"` vào enum)
- Test: `apps/writer/tests/test_prompt_contract.py`, `apps/writer/tests/test_refine.py`

**Quyết định cố định** (nội dung lấy từ spec §4):

**`writer.md`, khối `<giong_van>`:**

- Bỏ `mang đến`, `sở hữu`, `tối ưu`, `vượt trội`, `"không chỉ... mà còn"` khỏi danh sách "tránh".
- `đóng vai trò` vẫn tránh.
- Thêm bốn dòng:
  1. Giọng bán hàng như trang Hupuna, tối đa khoảng 4 lần mỗi 1.000 từ; câu bán hàng phải kèm thông số, quy cách hoặc cách làm.
  2. Phép thử thay tên đối thủ, kèm câu "không có căn cứ thì rút ngắn, không bịa".
  3. Cơ chế thay cảm giác.
  4. Nhịp câu (xen câu khoảng 6 từ với câu 15–20 từ) và đuôi câu treo (không kết câu bằng ", giúp…", ", nhằm…"), mỗi ý có một cặp ví dụ Máy/Người về bao bì.

**`task-intro.md`:**

- Thay câu "Không nói về chính bài và không liệt kê mục lục." bằng: được kết mở bài bằng đúng một câu dẫn nêu các phần sắp đọc, ví dụ "Bài viết dưới đây, Hupuna đi qua…".
- Thêm ba mẫu theo dạng bài như spec.
- Đổi "60–90 từ" thành "60–110 từ, câu 8–20 từ".

**`task-refine.md`:**

- Xóa câu "Không viết lại vì sở thích văn phong."
- Thêm mục 6 `giong_van`, chỉ cho bốn việc như spec.
- Thêm `giong_van` vào danh sách `kind`.

- [ ] **Step 1: Viết test**

```python
def test_voice_prompt_allows_sales_with_cap():
    text = load_prompt("writer", task="section").system  # dùng đúng hàm load sẵn có trong test_prompt_contract
    assert "4 lần mỗi 1.000 từ" in text and "thay tên đối thủ" in text
    assert "vượt trội" not in text.split("Tránh từ tuyệt đối")[1].split("\n")[0]

def test_refine_accepts_giong_van():
    # dùng helper sẵn có trong test_refine.py, một sửa kind="giong_van" xóa đuôi ", giúp quà chắc hơn"
    assert applied_text == "Chọn túi dày."
```

Viết theo các helper đang có trong hai file test.

- [ ] **Step 2: Chạy và xác nhận thất bại**

Run: `cd apps/writer && uv run pytest tests/test_prompt_contract.py tests/test_refine.py -q`
Expected: FAIL.

- [ ] **Step 3: Sửa ba prompt, `models.py`, `edit_service.py`, `writing.schema.ts`; build shared**

Run: `npm run build -w @seo/shared`

- [ ] **Step 4: Chạy test của writer, shared và web**

Run: `cd apps/writer && uv run pytest -q`, sau đó `npx vitest run` trong `packages/shared` và `npx vitest run src/app/writing` trong `apps/web`.
Expected: PASS, trừ các lỗi đã có từ trước. Ghi lại các lỗi đó nếu có.

- [ ] **Step 5: Commit (nếu được phép)**

`git commit -m "feat(writer): sales voice with cap, intro lead-in, refine voice edits"`

---

### Task 5: Script đo và so ba bài

**Files:**
- Create: `apps/writer/scripts/voice_report.py`
- Create: `apps/writer/tests/test_voice_report.py`

**Interfaces:**
- Produces: `report(text: str, focus_keyword: str) -> dict`, trả các khóa:
  - `words`
  - `sales_per_1000`
  - `ban_nen_per_1000`
  - `sentence_mean`
  - `sentence_stdev`
  - `keyword_paragraph_ratio`
  - `dangling_per_1000`

CLI: `uv run python scripts/voice_report.py --keyword "<từ khóa>" file1.txt file2.txt …`, in mỗi file một dòng. Danh sách cụm bán hàng đọc từ `apps/api/src/core/rules/config/phrases.vi.json` (`salesPhrases`), không chép lại.

- [ ] **Step 1: Test `report()` trên một đoạn ngắn có số đếm biết trước**

Ví dụ: 2 "bạn nên" trong 100 từ thì `ban_nen_per_1000 == 20.0`.

- [ ] **Step 2: Chạy và xác nhận thất bại, viết script, chạy lại và xác nhận qua**

Run: `cd apps/writer && uv run pytest tests/test_voice_report.py -q`

- [ ] **Step 3: Chuẩn bị ba văn bản trong scratchpad (không commit)**

1. Bài túi giấy cũ: bản nháp hiện tại, đọc qua `Store`.
2. Bài viết lại: tạo bài mới cùng từ khóa, duyệt dàn ý cũ, chạy viết bài. **Tốn lượt gọi AI, hỏi người dùng trước khi chạy.**
3. Bài `https://hupuna.com/hop-carton/`: phần nội dung chính, tải bằng curl vào scratchpad.

- [ ] **Step 4: Chạy `voice_report.py` trên ba file, và gửi ba văn bản qua `POST /rules/check`**

Kiểm tra:

- Bài hộp carton **không** bị WR-75, WR-76, WR-77 báo.
- Nếu bị, chỉnh ngưỡng trong `voice.rules.ts`, ghi lý do vào spec, chạy lại test Task 2.

- [ ] **Step 5: Gửi người dùng bảng số liệu và đường dẫn ba văn bản để họ tự đọc so sánh**

---

## Spec coverage

| Spec | Task |
|---|---|
| §1 nhóm bán hàng, WR-74, WR-05, WR-61 giữ nguyên, ghi đè Mongo | Task 1 |
| §2 bốn luật giọng | Task 2 |
| §3 dọn bằng code (lúc xuất chỉ xóa ký tự vô hình, để giữ đúng vị trí link) | Task 3 |
| §4 prompt và `giong_van` | Task 4 |
| §5 đo, thử ngưỡng trên bài hộp carton | Task 5 |
