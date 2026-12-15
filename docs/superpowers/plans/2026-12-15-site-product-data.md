# Dữ liệu sản phẩm thật từ website: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** AI viết bài dựa trên sản phẩm thật của Hupuna (quy cách, bảng thông số, giá) lấy từ plugin "API Sản phẩm", đi qua khối `<thong_tin_hupuna>`; người dùng xem và sửa được danh sách sản phẩm của bài.

**Architecture:** Catalog (Nest) lưu thêm `price`, `shortDescription`, `focusKeyword` và mô tả giữ dòng bảng. Writer chọn sản phẩm theo focus keyword rồi theo tên, dựng một khối "Sản phẩm trên website" nối vào `render_facts`; khối này đi vào evidence `company` của snapshot dàn ý, nên `DraftService._references` và luật WR-60 nhận giá mà không sửa luật. Web thêm danh sách sản phẩm vào `BriefCard`.

**Tech Stack:** NestJS + Jest (`apps/api`), Python FastAPI + pytest/mongomock (`apps/writer`), Next.js + Vitest (`apps/web`), Zod (`packages/shared`).

**Spec:** `docs/superpowers/specs/2026-12-15-site-product-data-design.md`

## Global Constraints

- Chỉ đọc: tool không gọi POST/PUT/PATCH/DELETE tới plugin hay WordPress. Khóa `SITE_PRODUCT_API_KEY` chỉ ở backend, chỉ qua header `X-API-Key`, không vào URL, log hay trình duyệt.
- Giá của sản phẩm này không gán cho sản phẩm khác: mỗi giá nằm ngay dưới tên sản phẩm của nó.
- Mỗi sản phẩm trong khối tối đa 4.000 ký tự, cả khối tối đa 10.000 ký tự; `Giá`, `Quy cách`, `Tóm tắt` không bị cắt, chỉ cắt `Mô tả`.
- Bài cũ không tự cập nhật: snapshot dàn ý đã đóng băng; chỉ dàn ý tạo mới nhận dữ liệu mới.
- Chạy theo lô luôn tự chọn sản phẩm (`product_ids = None`).
- Không có khóa API thì không có giá, không có focus keyword: hành vi chọn theo tên như cũ.
- Ngày đồng bộ lấy từ `syncedAt` của sản phẩm, hiện cho người duyệt; không đưa vào văn bài.
- Windows: pytest chạy với `--basetemp="C:/Users/vutha/AppData/Local/Temp/claude/s/266127337687/scratchpad/ptN"` (tạo thư mục trước); Python ghi file dùng `newline="\n"`; không chạy `prettier --write` lên file chưa từng format.
- Commit chỉ mang tên người dùng, không gắn tag Claude. Chỉ commit khi người dùng yêu cầu: các bước "Commit" dưới đây chỉ chạy khi được cho phép.
- Không gọi AI thật.

## Review Focus

1. Sản phẩm không có giá (89/292 có): khối không in dòng `Giá`, AI không được tự thêm giá (test ở Task 3).
2. Hai sản phẩm trùng tên hoặc cùng focus keyword: không in trùng, không trộn giá (Task 2).
3. `product_ids` trỏ tới sản phẩm đã bị xóa khỏi catalog: bỏ id đó, không báo lỗi (Task 2).
4. Mô tả rất dài (trung vị 7.700 ký tự): cắt ở ranh giới dòng, dòng bảng không bị cắt đôi (Task 3).
5. Catalog chưa đồng bộ hoặc Nest lỗi: bài vẫn tạo dàn ý được, không có khối sản phẩm (Task 3).

## File Structure

| File | Việc |
|---|---|
| `apps/api/src/core/catalog/html.ts` | thêm `toStructuredText` |
| `apps/api/src/core/catalog/woo.ts` | `parseApiProduct` đọc thêm `price`, `shortDescription`, `focusKeyword`, mô tả có dòng bảng |
| `apps/api/src/core/db/collections.ts` | `ProductDoc` thêm 3 trường tùy chọn |
| `apps/writer/writer/site_products.py` | `select_products`, `render_product_block`, `render_products_section` |
| `apps/writer/writer/context.py` | `render_facts(article, company, products=())` |
| `apps/writer/writer/brief.py`, `outline_service.py` | gọi chọn sản phẩm, bỏ sản phẩm khỏi `<tham_khao>` |
| `apps/writer/writer/store.py`, `models.py`, `views.py`, `routes_articles.py` | trường `product_ids`, route `PUT /articles/{id}/products` |
| `packages/shared/src/writing.schema.ts` | `productIds`, `ArticleProductsSchema` |
| `apps/web/src/app/writing/[id]/_components/brief-card.tsx` (+ file con mới `product-picker.tsx`) | danh sách sản phẩm |
| `CLAUDE.md` | luật mức 3 và bảng nguồn dữ liệu |

Nest không cần route mới: `WriterProxyController` đã chuyển mọi `/writing/*` sang writer.

---

### Task 1: Catalog lưu giá, mô tả ngắn, focus keyword, mô tả giữ bảng

**Files:**
- Modify: `apps/api/src/core/catalog/html.ts`, `woo.ts`, `apps/api/src/core/db/collections.ts`
- Test: `apps/api/src/core/catalog/html.spec.ts` (tạo mới), `woo.spec.ts`, `catalog.service.spec.ts`

**Interfaces:**
- Produces: `toStructuredText(html: string): string`; `CatalogProduct` thêm `price?: string`, `shortDescription?: string`, `focusKeyword?: string`; `GET /catalog/products` trả các trường này (cộng `syncedAt` đã có).

- [ ] **Step 1: Viết test đỏ cho `toStructuredText`** trong `html.spec.ts`:
  - `<table><tr><th>Khổ</th><td>40x30</td></tr><tr><td>Lớp</td><td>3</td></tr></table>` → `"Khổ | 40x30\nLớp | 3"`.
  - `<p>A</p><p>B<br>C</p><ul><li>x</li><li>y</li></ul>` → `"A\nB\nC\nx\ny"`.
  - `<script>x()</script><p>Khổ&nbsp;40 &#8211; dai</p>` → `"Khổ 40 – dai"`.
  - Ba dòng trống liền nhau thành không có dòng trống; khoảng trắng đầu/cuối dòng bị bỏ.
- [ ] **Step 2: Viết test đỏ cho `parseApiProduct`** trong `woo.spec.ts` (sửa test `reads the product API shape` đang có, vì kết quả thêm trường): đầu vào có `price: '5000'`, `short_description: '<p>Sóng B</p>'`, `seo: { focus_keyword: 'hộp c', robots: ['index'] }`, `description: '<table><tr><td>Lớp</td><td>3</td></tr></table>'` → có `price: '5000'`, `shortDescription: 'Sóng B'`, `focusKeyword: 'hộp c'`, `description: 'Lớp | 3'`. Thêm hai ca: `price: ''` và `price: '0'` thì không có khóa `price`; thiếu `seo` hoặc `focus_keyword` rỗng thì không có `focusKeyword`.
- [ ] **Step 3: Viết test đỏ trong `catalog.service.spec.ts`**: ca `with a product API key…` hiện có thêm `price`, `short_description`, `seo.focus_keyword` cho sản phẩm id 5, và khẳng định `svc.products()[0]` có `price`, `shortDescription`, `focusKeyword`, và sau `new CatalogService(...).onModuleInit()` (khởi động lại) các trường vẫn còn. Thêm khẳng định: mọi request tới `/wp-json/sp-api/` có `init.method` là `undefined` hoặc `'GET'`.
- [ ] **Step 4: Chạy**: `npx jest src/core/catalog` (cwd `apps/api`). Expected: các test mới FAIL.
- [ ] **Step 5: Cài đặt**
  - `html.ts`: `toStructuredText` dùng cùng `decode`; thay `</tr>`, `</p>`, `</li>`, `</h[1-6]>`, `<br>`, `</div>` bằng `\n`, `</td>`/`</th>` bằng ` | ` (ô cuối của dòng không để ` | ` thừa), bỏ thẻ còn lại, giải mã entity, NFC, chuẩn hóa từng dòng, bỏ dòng rỗng. Không đổi `toPlainText`.
  - `woo.ts`: `rawApiProduct` thêm `price: text`, `short_description: text`, `seo` thêm `focus_keyword: text`. `parseApiProduct` dùng `toStructuredText` cho `description`; `toPlainText` cho `shortDescription`. Chỉ thêm khóa khi giá trị không rỗng; `price` bỏ nếu không phải số dương. Sửa comment "Prices are deliberately not in the schema" thành nêu rõ: nhánh Woo Store không đọc giá, chỉ nhánh API sản phẩm.
  - `collections.ts`: `ProductDoc` thêm `price?: string; shortDescription?: string; focusKeyword?: string;`.
- [ ] **Step 6: Chạy lại** `npx jest src/core/catalog src/core/config` rồi `npx tsc --noEmit -p tsconfig.build.json`. Expected: PASS, không lỗi kiểu. (Hai test đỏ từ trước: `env.spec` thiếu `WRITING_BATCH_MAX_TOPICS`, `keywordtool` limit 300: không thuộc task này, không sửa.)
- [ ] **Step 7: Commit** `feat(catalog): keep price, short description, focus keyword and table rows from the product API`

---

### Task 2: Writer chọn sản phẩm cho bài

**Files:**
- Modify: `apps/writer/writer/site_products.py`
- Test: `apps/writer/tests/test_site_products.py`

**Interfaces:**
- Consumes: sản phẩm từ `be.products()` là dict có `id`, `name`, `url`, `attributes`, `description`, và tùy chọn `price`, `shortDescription`, `focusKeyword`, `syncedAt`.
- Produces: `select_products(products: list[dict], keywords: list[str], product_ids: list[int] | None, limit: int = 3) -> list[dict]`.

- [ ] **Step 1: Test đỏ** (thêm vào `test_site_products.py`, mỗi ca một test):
  - `product_ids=None`: sản phẩm có `focusKeyword` trùng từ khóa chính (so qua `fold`, bằng nhau hoặc một bên chứa trọn bên kia) đứng trước sản phẩm chỉ khớp tên; không trùng lặp; tối đa `limit`.
  - `product_ids=[2, 1]`: trả đúng thứ tự `[2, 1]`, bỏ qua tên/focus keyword; `product_ids=[]` → `[]`; id không có trong catalog bị bỏ (Review Focus 3).
  - Hai sản phẩm cùng focus keyword: cả hai xuất hiện một lần, thứ tự theo `id` tăng (Review Focus 2).
  - Không có `focusKeyword` ở bất kỳ sản phẩm nào: kết quả bằng `match_products(products, keywords, limit)`.
- [ ] **Step 2: Chạy** `uv run pytest tests/test_site_products.py --basetemp=...\pt1 -q` (cwd `apps/writer`). Expected: FAIL `select_products` chưa có.
- [ ] **Step 3: Cài đặt `select_products`** trong `site_products.py`: nếu `product_ids is not None` trả sản phẩm theo đúng thứ tự id, bỏ id không tồn tại; ngược lại ghép `[focus-keyword matches] + match_products(...)`, bỏ trùng theo `id`, cắt `limit`. Giữ `match_products` nguyên.
- [ ] **Step 4: Chạy lại** file test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(writer): choose site products by Rank Math focus keyword`

---

### Task 3: Dựng khối sản phẩm và đưa vào `<thong_tin_hupuna>`

**Files:**
- Modify: `apps/writer/writer/site_products.py`, `context.py`, `brief.py`, `outline_service.py`
- Test: `apps/writer/tests/test_site_products.py`, `test_brief.py`, `test_outline.py`, `test_snapshot.py`

**Interfaces:**
- Consumes: `select_products` (Task 2).
- Produces:
  - `render_products_section(products: list[dict]) -> str`: rỗng khi `products == []`; ngược lại bắt đầu bằng `Sản phẩm trên website Hupuna (đồng bộ ngày DD/MM/YYYY):` (ngày lấy từ `syncedAt` mới nhất trong danh sách, định dạng ngày/tháng/năm), rồi mỗi sản phẩm: `- Tên: …`, `  URL: …`, `  Giá: 12.000đ` (chỉ khi có `price`, định dạng chấm ngàn), `  Quy cách: Khổ: …; …`, `  Tóm tắt: …`, `  Mô tả:` kèm các dòng của mô tả.
  - `render_facts(article: dict, company: dict, products: list[dict] = ()) -> str`: như cũ, cộng `render_products_section(products)` ở cuối nếu không rỗng.
  - `selected_products(be, article: dict) -> list[dict]` trong `site_products.py`: `[]` khi `research_mode`, khi `be.products()` lỗi `BeError`; ngược lại `select_products(be.products(), [focus_keyword, *secondary], article.get("product_ids"))`.

- [ ] **Step 1: Test đỏ cho `render_products_section`**:
  - Sản phẩm đủ trường: có đúng các dòng nói trên theo đúng thứ tự, `Giá: 12.000đ` từ `price: "12000"`.
  - Không `price` → không có chữ `Giá:` (Review Focus 1).
  - Mô tả dài hơn 4.000 ký tự: tổng `Mô tả` bị cắt tại ranh giới dòng (mỗi dòng bảng còn nguyên, không dòng nào bị cắt đôi), còn `Giá`, `Quy cách`, `Tóm tắt` nguyên vẹn; mỗi sản phẩm ≤ 4.000 ký tự; 10 sản phẩm lớn thì cả khối ≤ 10.000 (Review Focus 4).
  - Hai sản phẩm: giá của từng sản phẩm đứng sau đúng tên của nó.
- [ ] **Step 2: Test đỏ cho `render_facts`** (`test_brief.py` hoặc file test của `context`): có `facts`, `company` và `products` thì thứ tự là facts → công ty → sản phẩm; `products` rỗng thì kết quả bằng hàm cũ (so sánh với chuỗi cố định).
- [ ] **Step 3: Test đỏ cho luồng**:
  - `test_outline.py`: tạo dàn ý với fake `be.products_data` có sản phẩm khớp: prompt `<thong_tin_hupuna>` chứa `Giá:` và tên sản phẩm; `<tham_khao>` không còn tài liệu `website: …`; snapshot lưu evidence `kind == "company"` có chứa dòng `Giá:`.
  - `be.products_error` đặt → vẫn tạo được dàn ý, không có khối sản phẩm (Review Focus 5).
  - `test_snapshot.py`/`test_draft.py`: bài viết từ snapshot đó gọi `check_article` với `facts` chứa giá; một câu trong bài nêu đúng giá đó không bị WR-60 báo.
  - `research_mode`: không có khối sản phẩm.
- [ ] **Step 4: Chạy** `uv run pytest tests/test_site_products.py tests/test_brief.py tests/test_outline.py tests/test_snapshot.py tests/test_draft.py --basetemp=...\pt2 -q`. Expected: các test mới FAIL.
- [ ] **Step 5: Cài đặt**
  - `site_products.py`: `render_products_section`, `selected_products`. Dùng lại cách ghép `Quy cách` của `render_product` hiện tại (cả dạng dict và list); đưa phần ghép đó ra hàm dùng chung nếu cần, không lặp lại. Cắt `Mô tả` theo dòng.
  - `context.py`: `render_facts` nhận `products`.
  - `brief.py`: trong `reference`, bỏ khối tạo `site_docs` từ sản phẩm (chỉ còn tài liệu kiến thức `load_knowledge`); `facts` trả về `render_facts(article, be.company(), selected_products(be, article))`. Giữ `render_product` và `match_products` nếu còn nơi khác dùng (`outline_service` gợi ý link dùng `match_products`); xóa `render_product` nếu không còn ai gọi, và xóa test của nó.
  - `outline_service._context`: `facts = "" if research_mode else render_facts(article, company, selected_products(self.be, article))`.
- [ ] **Step 6: Chạy toàn bộ writer**: `uv run pytest --basetemp=...\pt3 -q`. Expected: PASS (tăng so với 405). Test nào đang kỳ vọng tài liệu `website: …` trong `<tham_khao>` thì sửa theo hành vi mới và ghi vào ghi chú commit.
- [ ] **Step 7: Commit** `feat(writer): give the writer real site products and prices through the Hupuna facts block`

---

### Task 4: Trường `product_ids` và route sửa danh sách

**Files:**
- Modify: `apps/writer/writer/store.py` (`ARTICLE_DEFAULTS`), `models.py`, `views.py`, `routes_articles.py`
- Modify: `packages/shared/src/writing.schema.ts`
- Test: `apps/writer/tests/test_articles.py`, `packages/shared/src/writing.schema.test.ts`

**Interfaces:**
- Produces: `ARTICLE_DEFAULTS["product_ids"] = None`; `ArticleProducts(Camel)` với `product_ids: list[int] | None` (alias `productIds`, mỗi id > 0, tối đa 20, không trùng); `PUT /writing/articles/{id}/products` trả `ArticleDetail`; `GET /writing/articles/{id}/products` trả `{ auto: boolean, items: ProductBrief[] }` với `ProductBrief = { id: int, name: str, price: str | None, syncedAt: str | None }` là đúng các sản phẩm `selected_products(be, article)` chọn cho bài lúc này (`auto` = `product_ids is None`); catalog lỗi thì `items: []`; `ArticleDetail.product_ids: list[int] | None = None` (JSON `productIds`); `ArticleProductsSchema` và `productIds` nullable trong `ArticleDetailSchema` (mặc định `null`). `duplicate` chép `product_ids`.

- [ ] **Step 1: Test đỏ**:
  - `test_articles.py`: `PUT .../products` `{productIds: [3, 5]}` lưu và `GET` trả `productIds == [3, 5]`; `{productIds: null}` về `None`; `{productIds: [1, 1]}` và `[0]` và 21 phần tử → 422; sau `duplicate` bài mới có cùng `productIds`; bài đang bị khóa (`_held`) trả lỗi như route `facts`; `GET .../products` với bài `product_ids=None` trả `auto: true` và đúng các sản phẩm khớp (dùng `be.products_data` của fake), với `[2]` trả `auto: false` và chỉ sản phẩm 2, và `be.products_error` đặt thì trả `items: []`, mã 200.
  - `writing.schema.test.ts`: `ArticleDetailSchema` parse bài cũ không có `productIds` ra `productIds: null`; `ArticleProductsSchema` từ chối trùng và id ≤ 0.
- [ ] **Step 2: Chạy** pytest file đó và `npx vitest run src/writing.schema.test.ts` (cwd `packages/shared`). Expected: FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces; route mô phỏng `save_facts` (`_held(...)`, `views.detail`). Không đổi số cột hay thứ tự khóa của `detail` ngoài thêm `productIds`.
- [ ] **Step 4: Chạy lại** hai bộ test và `npx tsc --noEmit` cho `packages/shared` và `apps/web` (kiểu `ArticleDetail` đổi). Expected: PASS.
- [ ] **Step 5: Commit** `feat(writing): let the user choose which site products an article uses`

---

### Task 5: Giao diện chọn sản phẩm trong Brief

**Files:**
- Create: `apps/web/src/app/writing/[id]/_components/product-picker.tsx`
- Modify: `apps/web/src/app/writing/[id]/_components/brief-card.tsx`
- Test: `apps/web/src/app/writing/[id]/_utils/product-picker.test.ts` (hàm thuần)

**Interfaces:**
- Consumes: `GET writing/articles/{id}/products` (danh sách đang dùng, Task 4); `GET catalog/products` qua `callBe` chỉ để ô tìm thêm sản phẩm (kiểu: `id`, `name`, `price?`, `syncedAt`); `PUT writing/articles/{id}/products`.
- Produces: `nextProductIds(currentIds: number[], action: { remove: number } | { add: number } | { reset: true }): number[] | null` (`currentIds` là id đang dùng lấy từ `items`) trong `_utils/product-picker.ts`; `<ProductPicker detail patch />`.

- [ ] **Step 1: Test đỏ cho `nextProductIds`**: `remove` bỏ id khỏi `currentIds`; `add` không thêm trùng và dừng ở 20; `reset` trả `null`; hết sản phẩm thì trả `[]` (khác `null`).
- [ ] **Step 2: Chạy** `npx vitest run src/app/writing` (cwd `apps/web`). Expected: FAIL.
- [ ] **Step 3: Cài đặt**
  - `ProductPicker` trong `BriefCard`, đặt trước ô "Thông tin Hupuna": tiêu đề "Sản phẩm dùng cho bài"; mỗi dòng: tên, giá (`12.000đ`) hoặc "chưa có giá", ngày đồng bộ; nhãn "tự chọn" khi `productIds === null`, "đã sửa" khi khác; nút bỏ từng dòng; ô tìm theo tên trong catalog để thêm; nút "Về tự chọn" (gọi `reset`). Lưu bằng `PUT .../products`, `patch({ productIds })`.
  - Danh sách hiển thị lấy từ `GET .../products` (đúng cái writer sẽ dùng, gồm cả sản phẩm chọn theo focus keyword). Mọi thao tác bỏ/thêm gọi `nextProductIds(items.map(i => i.id), action)` rồi `PUT`; sau khi lưu, tải lại danh sách.
  - Khi `productIds` đổi sau khi đã có dàn ý (`detail.outline` khác `null`): hiện dòng nhắc "Tạo lại dàn ý để dữ liệu mới có hiệu lực".
  - Không có sản phẩm nào (catalog chưa đồng bộ): hiện "Chưa có dữ liệu sản phẩm. Đồng bộ ở màn Website." thay cho danh sách.
- [ ] **Step 4: Chạy** `npx vitest run src/app` và `npx tsc --noEmit` (cwd `apps/web`). Expected: PASS, 231 test trở lên.
- [ ] **Step 5: Mở app thử thật** (`npm run local`): tạo bài, bỏ một sản phẩm, thêm một sản phẩm, "Về tự chọn", tải lại trang; ghi kết quả. Không gọi AI.
- [ ] **Step 6: Commit** `feat(web): list and edit the site products an article uses`

---

### Task 6: Prompt nói rõ nguồn giá

**Files:**
- Modify: `apps/writer/prompts/writer.md`, `planner.md`, `task-section.md`
- Test: `apps/writer/tests/test_prompt_contract.py`

- [ ] **Step 1: Test đỏ** trong `test_prompt_contract.py`: ba file trên mỗi file có chứa cụm `giá trên website` và `giá tham khảo` (khớp bằng `fold`), và `task-section.md` vẫn còn câu cấm tự thêm lời mời báo giá.
- [ ] **Step 2: Chạy** `uv run pytest tests/test_prompt_contract.py --basetemp=...\pt4 -q`. Expected: FAIL.
- [ ] **Step 3: Sửa prompt**, mỗi file đúng một câu, đặt cạnh chỗ đang nói giá chỉ theo `<thong_tin_hupuna>` (`planner.md` dòng 31 và 42; `task-section.md` dòng 13; `writer.md` tìm bằng `giá`): "Giá của sản phẩm trong khối “Sản phẩm trên website Hupuna” là giá trên website tại ngày đồng bộ: khi viết, ghi là giá tham khảo, đi kèm đúng tên sản phẩm, không suy ra giá cho quy cách hay sản phẩm khác." Không đụng `assistant.md`.
- [ ] **Step 4: Chạy lại** `uv run pytest --basetemp=...\pt5 -q`. Expected: PASS.
- [ ] **Step 5: Commit** `docs(writer): prompts say site product prices are citable as reference prices`

---

### Task 7: Luật mức 3 trong tài liệu dự án

**Files:**
- Modify: `CLAUDE.md`
- Memory: `C:\Users\vutha\.claude\projects\E--tool\memory\writing-architecture-v2.md`

- [ ] **Step 1:** Trong `CLAUDE.md` mục "Quy tắc bắt buộc với AI", mức (3): thêm "Ngoại lệ chốt 2026-12-15: giá có thể lấy từ giá sản phẩm trên website qua plugin API sản phẩm (chỉ đọc); thông tin khác về Hupuna vẫn chỉ từ ô \"Thông tin của Hupuna\"." Bảng "Nguồn dữ liệu": thêm dòng "Plugin API sản phẩm của website | tên, quy cách, mô tả, giá, focus keyword, noindex | GET `/wp-json/sp-api/v1/products?full=1`, khóa `SITE_PRODUCT_API_KEY`, chỉ đọc"; ở dòng "Trang sản phẩm trên website" ghi "dự phòng khi chưa có khóa". Đổi dòng "Catalog: …nguồn duy nhất cho thông số" nếu mâu thuẫn.
- [ ] **Step 2:** Cập nhật memory `writing-architecture-v2.md` một đoạn về quyết định đổi mức 3; kiểm `MEMORY.md` đã có dòng trỏ tới file này (không tạo file trùng).
- [ ] **Step 3: Chạy toàn bộ kiểm tra cuối**: `npx jest src/core src/modules/writing-batches` (`apps/api`, kỳ vọng chỉ còn 2 test đỏ cũ), `uv run pytest -q` (`apps/writer`), `npx vitest run src/app` và `npx tsc --noEmit` (`apps/web`).
- [ ] **Step 4: Commit** `docs: level-3 facts may use the website product price`

---

## Việc người dùng tự làm (không thuộc plan)

1. Cài plugin 1.1.0 lên hupuna.com (`E:\Load\api-san-pham\api-san-pham\api-san-pham.php`).
2. "Tạo khóa mới" trong Cài đặt → API Sản phẩm, dán vào `apps/api/.env` dòng `SITE_PRODUCT_API_KEY=...`, khởi động lại API, đồng bộ catalog.
3. Để ô "Quyền ghi" của plugin **tắt**.

## Self-review

- Spec §1 → Task 1; §2 → Task 2 và 4; §3 → Task 3 và 6; §4 → Task 5; §5 → Task 7. Mục "Không được xảy ra": ghi (Task 1, test chỉ GET), trộn giá (Task 3), khóa (đã có từ trước, Task 1 chỉ giữ).
- Task 5 lấy danh sách đang dùng từ route đọc của writer (Task 4), nên web không phải mô phỏng quy tắc chọn.
