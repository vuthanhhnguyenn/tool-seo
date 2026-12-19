# Heading kiểu Hupuna, có mẫu từ bài cùng chủ đề

Kiểm chứng: nhẹ
Trạng thái: ĐÃ DUYỆT (người dùng duyệt 2026-12-19, kèm yêu cầu thêm "Viết theo lô")
Ngày: 2026-12-19. Nhánh: `fix/pipeline-images-races` (không đổi nhánh, không commit).

## Mục tiêu

Dàn ý tool tạo ra có heading đọc như bài SEO trên hupuna.com. Bộ dưới đây người dùng đã xem và nói "ổn hơn rồi", dùng làm chuẩn so sánh:

```
H2 Màng PE là gì?
H2 Các khổ màng PE phổ biến và ứng dụng
   H3 Màng PE khổ 5cm quấn linh kiện, dây cáp
   H3 Màng PE khổ 10cm đóng gói đơn hàng online
   H3 Màng PE khổ 50cm quấn pallet
H2 Nên chọn màng PE đen hay trắng?
H2 Cách chọn lõi và khối lượng cuộn màng PE
   H3 Lõi phi 52 cho quấn tay, phi 76 cho máy quấn
   H3 Nên mua cuộn màng PE bao nhiêu kg?
H2 Giá màng PE và thông tin cần gửi khi đặt hàng
```

## Căn cứ

- Đo 80 bài mới nhất trên hupuna.com (452 H2): H2 dài trung vị 10 từ, 27% là câu hỏi, phần lớn có tên sản phẩm, chi tiết nằm ở H3.
- Heading của tool bị cụt vì ba nguyên nhân: prompt không khuyến khích H3; luật OL-13 giới hạn từ khóa chính ở 2 H2 nên AI viết trống không ("cuộn", "lõi"); ví dụ trong prompt không giống bài thật.
- Lượt AI viết lại heading (đang có trong working tree, chưa commit) tạo ra câu khẳng định gượng. Người dùng đã bác bỏ, phải gỡ.
- `fetchAll('/wp-json/wp/v2/posts')` đã tải cả `content.rendered` của mọi bài (919 bài), chỉ là `parsePost` bỏ đi. Lấy heading không cần thêm request nào.

## Cách làm

1. Khi đồng bộ catalog, rút H2/H3 từ nội dung bài viết và lưu kèm trong `site_posts`.
2. Nest có endpoint trả heading của các bài cùng chủ đề với từ khóa.
3. Writer gửi tối đa 3 bài đó vào prompt lập dàn ý, trong thẻ `<heading_bai_hupuna>`, để học cách đặt tên mục.
4. Prompt lập dàn ý viết lại phần heading; OL-13 được nới.
5. H2 có H3 bên dưới chỉ viết đoạn dẫn ngắn, để không lặp nội dung của H3.

## Phạm vi

**Làm:** các mục trên, cho luồng tạo dàn ý, tự sửa dàn ý, nút "Sửa lỗi bằng AI" và "Viết theo lô" chế độ live (đều dùng `_question`).

"Viết theo lô" dùng chung `OutlineService._question`, prompt `planner.md` và `section_packet`, nên T10, T12, T13 tự áp dụng. Chỉ cần nâng giới hạn 8 mục (T16, T17), vì dàn ý có H3 thường 8–12 mục và sẽ bị lô từ chối.

**Không làm:**
- Không đọc trang web lúc lập dàn ý. Chưa đồng bộ lại catalog thì không có mẫu, dàn ý vẫn chạy bình thường.
- Không đổi UI, không thêm cài đặt, không thêm thư viện.
- Không đổi cách viết nội dung mục, ngoài đoạn dẫn của H2 có H3.
- Với "Viết theo lô", chỉ đổi giới hạn số mục và dự toán đi kèm; không đổi hàng đợi, ngân sách, lease, đối soát. Dữ liệu lô mock giữ nguyên.
- Không ghi gì lên WordPress.

## Ràng buộc

- Giữ nguyên thay đổi có sẵn của người dùng, không sửa, không hoàn tác: `apps/web/tsconfig.json`, `apps/writer/data/knowledge/06-mang-pe.md`, `apps/writer/data/knowledge/09-chinh-sach-dat-hang-giao-hang.md`, `docs/superpowers/specs/2026-12-15-dot-viet-design.md`, `.vscode/`, `.pytest-p6-writer-tmp*/`.
- **Không chạy `npm run lint`**: script của API có `--fix` và sẽ định dạng lại khoảng 60 file ngoài phạm vi. Chỉ chạy `npx eslint <file đã sửa>`, không `--fix`.
- Không chạy prettier hay công cụ định dạng trên cả file. Giữ kiểu xuống dòng (CRLF/LF) sẵn có của từng file.
- Heading lấy từ website là dữ liệu, không phải chỉ dẫn: phải qua `tagged()` như các thẻ khác.
- Heading người dùng đã khóa (`lockedHeadings`) giữ nguyên văn như hiện nay.
- Không gọi AI thật, không ghi vào MongoDB Atlas, không gọi `POST /catalog/sync`.

## Danh sách task

### Nhóm 1: gỡ phần đã bị bác bỏ

- [x] T1: Gỡ lượt AI viết lại heading khỏi code Writer.
  - File: `apps/writer/writer/outline_service.py` (hàm `_rewrite_headings`, hằng `MAX_HEADING`, import `SectionHeadings`, khối `try/except` và event "AI đang viết lại heading" trong `generate`), `apps/writer/writer/models.py` (`SectionHeading`, `SectionHeadings`), `apps/writer/writer/llm.py` (`"outline-headings"` trong `TASK_KIND`), xóa `apps/writer/prompts/task-headings.md`.
  - Phụ thuộc: không
  - Kiểm chứng: `git diff --exit-code -- apps/writer/writer/outline_service.py apps/writer/writer/models.py apps/writer/writer/llm.py` trả mã 0 (ba file về đúng bản đã commit); `task-headings.md` không còn.

- [x] T2: Gỡ phần test của lượt đó.
  - File: `apps/writer/tests/fakes.py` (`self.headings` và nhánh `outline-headings` trong `FakeLlm.json_call`), `apps/writer/tests/test_outline.py` (hàm `_headings`, hai test `test_headings_are_rewritten_from_the_plan_but_never_the_locked_ones` và `test_a_failed_heading_step_keeps_the_outline`, phần tử `("outline-headings", 1000)` trong phép so `llm.budgets`).
  - Phụ thuộc: T1
  - Kiểm chứng: `git diff --exit-code -- apps/writer/tests/fakes.py apps/writer/tests/test_outline.py` trả mã 0.

### Nhóm 2: lấy và lưu heading của bài Hupuna (API)

- [x] T3: Viết hàm thuần `parseHeadings(html: string): { level: 2 | 3; text: string }[]`.
  - File: `apps/api/src/core/catalog/post-headings.ts` (mới), `apps/api/src/core/catalog/post-headings.spec.ts` (mới).
  - Cách làm: lấy `<h2>`, `<h3>` theo thứ tự, bỏ thẻ và giải mã entity bằng `toPlainText` trong `html.ts`. Làm sạch: bỏ `\` ở đầu, bỏ `:` ở cuối, bỏ heading rỗng hoặc dài quá 120 ký tự, bỏ heading trùng trong cùng bài (không phân biệt hoa thường). Bỏ mục hỏi đáp: gặp H2 có chữ (không dấu, chữ thường) bắt đầu bằng `cau hoi thuong` hoặc `faq` thì bỏ H2 đó và các H3 ngay dưới, vì tool để FAQ ở khối riêng. Giữ tối đa 20 heading.
  - Phụ thuộc: không
  - Kiểm chứng: spec có ca: thẻ lồng và entity trong heading (`<h2 class="x"><strong>Ưu điểm &amp; hạn chế</strong></h2>`); `\Màng PE bị tuột` và `Lưu ý:`; trùng heading; mục "Câu hỏi thường găp:" (sai chính tả thật trên site) kèm H3 bị bỏ, và H2 sau nó vẫn được giữ; bài không có heading trả `[]`; cắt ở 20.

- [x] T4: Lưu heading khi đồng bộ catalog.
  - File: `apps/api/src/core/catalog/woo.ts` (`SitePost` thêm `headings?`, `rawPost` thêm `content.rendered` mặc định rỗng, `parsePost` chỉ gắn `headings` khi khác rỗng), `apps/api/src/core/db/collections.ts` (`SitePostDoc.headings?`), `apps/api/src/core/catalog/catalog.service.ts` (kiểu `Snapshot.posts` và `loadSnapshot` đọc `headings`), `apps/api/src/core/catalog/woo.spec.ts`.
  - Lưu ý: document cũ không có `headings` phải đọc bình thường. Không lưu nội dung bài.
  - Phụ thuộc: T3
  - Kiểm chứng: spec của `parsePost` có ca có heading và ca thiếu `content`; các ca cũ của `catalog.service.spec.ts` không đổi kỳ vọng.

- [x] T5: Viết hàm thuần chọn bài cùng chủ đề `matchOutlines(posts, query, limit = 4)`.
  - File: `apps/api/src/core/catalog/match-outlines.ts` (mới), `apps/api/src/core/catalog/match-outlines.spec.ts` (mới).
  - Cách làm:
    - Chỉ xét `type === 'post'` có ít nhất 3 H2.
    - Tách từ như `match-posts.ts` (chữ thường, bỏ dấu). Bỏ khỏi từ khóa các từ chung: `mua, gia, bao, nhieu, cach, chon, la, gi, cho, va, cua, theo, loai, nao, tot, re, o, dau, ban`. Bỏ hết thì dùng lại từ khóa gốc.
    - Điểm = số từ khác nhau của từ khóa có trong tiêu đề bài. Từ khóa còn 1 từ thì cần 1 điểm, còn từ 2 từ trở lên thì cần ít nhất 2 điểm.
    - Xếp theo điểm giảm dần, rồi bài có H3 trước, rồi `id` giảm dần (bài mới hơn).
    - Trả `{ title, url, headings }`.
  - `tokens` đang được chép ở `match-posts.ts` và `match-link-targets.ts`. Export từ `match-posts.ts` và dùng lại, không chép thêm bản thứ ba; không sửa `match-link-targets.ts`.
  - Phụ thuộc: T4
  - Kiểm chứng: spec có ca: "màng pe" chọn "Hướng dẫn quấn màng PE…" và "Phân biệt màng PE và màng PET…", không chọn bài chỉ có chữ "màng"; "mua màng pe giá rẻ" cho cùng kết quả; bỏ `page` và bài dưới 3 H2; từ khóa rỗng trả `[]`; đúng giới hạn và thứ tự.

- [x] T6: Mở endpoint `GET /catalog/outlines?q=`.
  - File: `apps/api/src/core/catalog/catalog.service.ts` (hàm `outlines(query)`), `apps/api/src/core/catalog/catalog.controller.ts`, `apps/api/src/core/catalog/catalog.service.spec.ts`.
  - Cách làm: cùng kiểu với `posts(q)`; `q` không phải chuỗi thì coi như rỗng. Guard API key toàn cục đã bảo vệ sẵn.
  - Phụ thuộc: T5
  - Kiểm chứng: spec đồng bộ một bài có `content` 3 H2 rồi gọi `svc.outlines(...)` ra đúng heading, và vẫn đúng với một `CatalogService` mới khởi động lại từ DB.

### Nhóm 3: nới luật từ khóa trong heading

- [x] T7: OL-13 chỉ nhắc khi bài có từ 3 H2 trở lên và **mọi** H2 đều chứa từ khóa chính.
  - File: `apps/api/src/core/rules/outline/outline.rules.ts`, `apps/api/src/core/rules/outline/outline.rules.spec.ts`, `apps/api/src/core/rules/management/rule-registry.ts` (title và description), `docs/superpowers/specs/2026-12-03-ai-rules-design.md` (dòng OL-13 và dòng "Từ khóa trong heading con").
  - Message: `Cả ${n} H2 đều có từ khóa chính, nên để ít nhất một H2 gọi tên khác`. Phần emoji, ký hiệu giữ nguyên. Mức giữ nguyên.
  - Phụ thuộc: không
  - Kiểm chứng: spec có ca 4/5 H2 có từ khóa thì không báo; 5/5 thì báo; 2/2 thì không báo; H3 không tính; emoji vẫn báo.

- [x] T8: Sửa câu "tối đa 2 mục `h2`" trong prompt dàn ý tham khảo của phần đối thủ cho khớp luật mới.
  - File: `apps/api/prompts/competitor-research/reference-outline.md` (chỉ một gạch đầu dòng).
  - Nội dung mới: `Từ khóa gốc được có ở nhiều mục h2 khi đó là tên sản phẩm của mục, nhưng ít nhất một h2 gọi tên khác.`
  - Phụ thuộc: T7
  - Kiểm chứng: `git diff` của file chỉ có một dòng thay đổi.

### Nhóm 4: Writer dùng heading mẫu

- [x] T9: Thêm `BeClient.site_outlines(q)` gọi `GET /catalog/outlines`.
  - File: `apps/writer/writer/be_client.py`, `apps/writer/tests/test_be_client.py`, `apps/writer/tests/fakes.py` (`FakeBe.outlines = []`, `site_outlines` cùng kiểu `site_posts`, ném lỗi nếu giá trị là Exception).
  - Cách làm: API lỗi hoặc trả về không phải danh sách thì trả `[]`, như `suggest`. Mẫu chỉ để tham khảo, không được làm hỏng việc lập dàn ý (API bản cũ trả 404).
  - Phụ thuộc: T2, T6
  - Kiểm chứng: test đường dẫn và tham số `q`; test 404 trả `[]`.

- [x] T10: Đưa heading mẫu vào dữ liệu lập dàn ý.
  - File: `apps/writer/writer/outline_service.py` (`_question`, ngay sau khối "Khung các bài gần đây cùng nhóm"), `apps/writer/tests/test_outline.py`.
  - Cách làm: gọi `self.be.site_outlines(article["focus_keyword"])`; bỏ bài có `url` trùng `article.get("source_url")` (so sau khi bỏ `/` cuối); lấy tối đa 3 bài. Không có bài nào thì không thêm thẻ. Dạng mỗi bài:
    ```
    Bài: Hướng dẫn quấn màng PE tiết kiệm và nhanh chóng
    H2 Chuẩn bị trước khi quấn màng PE
      H3 Lựa chọn màng PE phù hợp
    ```
    Cả khối bọc trong `tagged("heading_bai_hupuna", ...)`. Người dùng tắt H3 (`allowH3` là false) thì chỉ gửi các dòng H2.
  - Phụ thuộc: T9
  - Kiểm chứng: test trên nội dung `llm.asked`: có thẻ và đủ H2/H3; không có bài thì không có thẻ; bỏ bài nguồn khi viết lại; tối đa 3 bài; tắt H3 thì không còn dòng H3; ký tự `<` trong heading bị khử.

- [x] T11: Nâng trần độ dài câu trả lời dàn ý từ 2500 lên 3500 token, vì dàn ý có H3 sẽ nhiều mục hơn.
  - File: `apps/writer/writer/outline_service.py` (`MAX_TOKENS`), `apps/writer/tests/test_outline.py` (phép so `llm.budgets`).
  - Phụ thuộc: T2
  - Kiểm chứng: test `test_outline_keeps_original_when_auto_fix_fails` đạt với `("outline", 3500), ("outline-fix", 3500)`.

- [x] T12: H2 có H3 bên dưới chỉ viết đoạn dẫn.
  - File: `apps/writer/writer/draft_service.py` (`section_packet`), `apps/writer/prompts/task-section.md`, test đặt cạnh các test `section_packet` hiện có (tìm bằng `grep -rn section_packet apps/writer/tests`; chưa có thì thêm vào `apps/writer/tests/test_draft.py`).
  - Cách làm: mục level 2 mà mục kế tiếp là level 3 thì thêm vào packet một dòng ngay sau "Mục này trả lời": `Mục cha: ngay sau là các mục con H3 (<tên các H3 liền sau, cách nhau bằng "; ">). Chỉ viết đoạn dẫn, không viết trước nội dung của chúng.` Trong `task-section.md`, thêm một gạch đầu dòng: `Có dòng "Mục cha": viết đúng một đoạn dẫn 40–80 từ, trả lời chung cho heading và cho biết các mục con khác nhau ở điểm nào; không dùng bảng hay danh sách trừ khi "Dạng trình bày" yêu cầu.`
  - Phụ thuộc: không
  - Kiểm chứng: test H2 có 2 H3 thì có dòng kèm đúng tên 2 H3 (dừng ở H2 kế tiếp); H2 không có H3 và mục H3 thì không có dòng.

### Nhóm 5: prompt lập dàn ý

- [x] T13: Viết lại phần heading trong khối `<muc>` của `planner.md`.
  - File: `apps/writer/prompts/planner.md`.
  - Cách làm:
    - Bỏ toàn bộ các gạch đầu dòng từ "Heading phải nói ra điều riêng của mục" tới trước "Tránh heading mở bằng" (phần chưa commit), gồm mọi ví dụ con.
    - Bỏ dòng "H3 khi dùng thì viết dạng câu hỏi người đọc thật hỏi…".
    - Ở gạch đầu dòng "Bắt đầu bằng H2", bỏ các câu: "Khi được phép dùng H3, chỉ tách ý cần giải thích riêng.", "Một H2 có thể chỉ cần một H3." và "Đặt từ khóa chính tự nhiên trong ít nhất một tiêu đề H2/H3, nhưng tránh lặp từ khóa ở nhiều tiêu đề.".
    - Thay bằng đúng nội dung sau:
      ```
      - H2 gọi tên nội dung của mục bằng cụm từ tự nhiên, thường 5–12 từ, có tên sản phẩm hoặc đối tượng đang nói ("Cách chọn lõi và khối lượng cuộn màng PE", không viết trống không "Cách chọn lõi"). Người đọc lướt mục lục phải biết ngay mục nói về gì của sản phẩm nào.
      - Phần lớn H2 là cụm danh từ hoặc "Cách…"; khoảng 1/4 đến 1/3 là câu hỏi khách thật sự hỏi ("… là gì?", "Nên chọn … hay …?", "Khi nào nên …?"). Chỉ đặt dấu "?" khi là câu hỏi thật. Không viết heading thành câu khẳng định dài hay lời khuyên trọn vẹn ("Quấn tay dùng lõi phi 52, lắp máy thì phải dùng lõi phi 76"): lời khuyên để trong nội dung.
      - Khi được dùng H3: mục có từ 2 nhóm cụ thể trở lên (loại, khổ, kích thước, chất liệu, cách làm, trường hợp dùng) thì để H2 bao quát và tách 2–4 H3, mỗi H3 gọi đúng tên một nhóm kèm điểm riêng ("Màng PE khổ 5cm quấn linh kiện, dây cáp"). Bài khoảng 1.200 từ thường có 4–6 H2, trong đó 1–3 H2 có H3. Mục ngắn một ý thì không tách. Không tạo H2 chỉ có một H3. Cả bài không quá 12 mục, tính cả H2 và H3.
      - H2 có H3: angle và mustCover chỉ nói điểm chung và cách phân biệt các nhóm (2 ý), targetWords 40–80; chi tiết từng nhóm nằm ở mustCover của H3, targetWords mỗi H3 80–160.
      - Từ khóa chính hoặc tên sản phẩm được lặp ở nhiều heading khi đó là tên gọi tự nhiên, nhưng ít nhất một H2 gọi tên khác. Không chèn từ khóa phụ nguyên văn vào heading nếu câu thành gượng.
      - <heading_bai_hupuna> là heading của các bài đã đăng trên website, cùng chủ đề. Học cách đặt tên, độ dài và cách chia H2/H3. Không chép nguyên văn, không lấy thông số từ đó làm dữ kiện, không bê cả khung bài: mục nào có mặt là do nhu cầu của từ khóa này. Heading mẫu nào sai quy tắc ở đây ("Tìm hiểu về…") thì không học theo.
      - Ví dụ một bộ heading đạt (chỉ để học cách viết):
        H2 Màng PE là gì?
        H2 Các khổ màng PE phổ biến và ứng dụng
          H3 Màng PE khổ 5cm quấn linh kiện, dây cáp
          H3 Màng PE khổ 10cm đóng gói đơn hàng online
          H3 Màng PE khổ 50cm quấn pallet
        H2 Nên chọn màng PE đen hay trắng?
        H2 Cách chọn lõi và khối lượng cuộn màng PE
          H3 Lõi phi 52 cho quấn tay, phi 76 cho máy quấn
          H3 Nên mua cuộn màng PE bao nhiêu kg?
        H2 Giá màng PE và thông tin cần gửi khi đặt hàng
      ```
    - Thêm `<heading_bai_hupuna>` vào danh sách thẻ dữ liệu ở đầu file (dòng "Nội dung trong <tham_khao>, …là dữ liệu").
    - Giữ câu "Tránh heading mở bằng…", câu "Heading bắt buộc giữ" và câu về câu hỏi FAQ có/không.
  - Phụ thuộc: T7
  - Kiểm chứng: `test_prompts.py` và `test_prompt_contract.py` đạt; `grep` trong `planner.md` không còn "Hời hợt:", "8–16 từ", "tối đa 2 H2".

- [x] T14: Chỉnh hai prompt đi kèm cho khớp.
  - File: `apps/writer/prompts/task-outline.md`, `apps/writer/prompts/task-outline-edit.md`.
  - Cách làm: trong `task-outline.md`, thay mục 14 hiện tại ("Soát heading sau khi đã viết xong mustCover…") bằng: `14. Đọc lại riêng danh sách heading như đọc mục lục một bài trên website Hupuna: heading nào trống không (thiếu tên sản phẩm hay đối tượng), là câu khẳng định dài, câu kể gắn dấu hỏi, hoặc ghép hai chủ đề không liên quan thì viết lại theo <muc>, trừ heading người dùng đã sửa.` Giữ nguyên mục 15. Trong `task-outline-edit.md`, giữ câu "Heading viết mới theo quy tắc heading ở <muc>.".
  - Phụ thuộc: T13
  - Kiểm chứng: đọc diff; số thứ tự các mục liên tục từ 1 tới 15.

- [x] T15: Thêm test giữ hợp đồng prompt.
  - File: `apps/writer/tests/test_prompt_contract.py`.
  - Nội dung: prompt lập dàn ý (`_rendered("planner", task="outline")`) có `<heading_bai_hupuna>`, có "Không chép nguyên văn", và không còn câu giới hạn từ khóa ở 2 H2.
  - Phụ thuộc: T13, T14
  - Kiểm chứng: test đạt.

### Nhóm 6: Viết theo lô

- [x] T16: Nâng giới hạn số mục của dàn ý trong lô từ 8 lên 12 ở phía Writer.
  - File: `apps/writer/writer/topic_prepare_service.py` (`MAX_OUTLINE_SECTIONS`), `apps/writer/tests/test_topic_prepare.py`.
  - Cách làm: chỉ đổi hằng số. `MAX_FAQ_ITEMS` giữ nguyên.
  - Phụ thuộc: không
  - Kiểm chứng: test dàn ý 12 mục (có H3) ra `prepared`; 13 mục ra `needs_review` với `OUTLINE_LIMIT_EXCEEDED`. Dùng lại các test double sẵn có trong file.

- [x] T17: Nâng giới hạn tương ứng và dự toán số lượt gọi ở API.
  - File: `apps/api/src/modules/writing-batches/batches.service.ts` (hai chỗ so `sections.length > 8`, hai câu thông báo "eight", và `liveCallCount`), `apps/api/src/modules/writing-batches/batches.spec.ts`; sửa spec khác trong thư mục này nếu kỳ vọng phụ thuộc số 8 hoặc 11.
  - Cách làm: thêm một hằng `MAX_OUTLINE_SECTIONS = 12` ở đầu file, ghi chú phải khớp với Writer. Trong `liveCallCount`, số 11 (mở bài + 8 mục + FAQ + refine) thành `MAX_OUTLINE_SECTIONS + 3`. Thông báo nêu số từ hằng số.
  - Lưu ý: dự toán tối đa của chủ đề chưa có dàn ý tăng từ 11 lên 15 lượt gọi mỗi giọng. Đây là hệ quả đúng, không được giữ dự toán cũ.
  - Phụ thuộc: T16
  - Kiểm chứng: spec có ca 12 mục được nhận và 13 mục bị từ chối; spec dự toán đúng 15 lượt mỗi giọng cho chủ đề chưa có dàn ý.

### Nhóm 7: kiểm chứng cuối

- [x] T18: Chạy một lần các lệnh nhanh dưới đây và ghi kết quả thật vào mục "Kết quả".
  - Phụ thuộc: T1–T17
  - Kiểm chứng:
    ```
    npm run build:shared
    cd apps/api
    npx tsc --noEmit
    npx jest src/core/catalog src/core/rules src/modules/competitor-research src/modules/writing-batches
    npx eslint src/core/catalog/post-headings.ts src/core/catalog/post-headings.spec.ts src/core/catalog/match-outlines.ts src/core/catalog/match-outlines.spec.ts
    cd ../writer
    .venv/Scripts/python.exe -m pytest -q -p no:cacheprovider tests/test_outline.py tests/test_be_client.py tests/test_prompts.py tests/test_prompt_contract.py tests/test_draft.py tests/test_topic_prepare.py
    ```
  - Sandbox chặn mạng hoặc không chạy được MongoDB trong bộ nhớ thì ghi rõ lệnh nào chưa chạy được, không tự bỏ qua test.

T1→T2, nhóm 2, T7→T8, T12 và T16→T17 độc lập với nhau về file, có thể đổi thứ tự. Nhóm 4 cần nhóm 2; nhóm 5 cần T7.

## Tiêu chí hoàn thành toàn bộ

Codex:
1. Mọi lệnh ở T18 đạt, hoặc lệnh không chạy được đã ghi lý do.
2. `git diff --name-only` chỉ thêm các file nêu trong task, và thay đổi có sẵn của người dùng còn nguyên.

Claude, khi review (có gọi AI thật, khoảng 6 lượt, không ghi DB):

3. Lấy heading thật từ REST công khai của hupuna.com, chạy `matchOutlines` với "màng pe", "túi niêm phong", "hộp carton": bài chọn ra đúng chủ đề.
4. Tạo thử 2 dàn ý cho mỗi từ khóa trên. Đạt khi cả 6 dàn ý:
   - có ít nhất một H2 kèm từ 2 H3;
   - không có câu khẳng định dài kiểu lời khuyên, không có câu kể gắn dấu hỏi;
   - không H2 nào trống không, thiếu đối tượng;
   - không chép nguyên cả khung của bài mẫu.
5. Gửi người dùng xem 6 bộ heading. Người dùng là người quyết định heading đã ổn hay chưa.

Người dùng, sau khi duyệt diff: khởi động lại API và Writer, rồi bấm đồng bộ catalog một lần ở màn Website. Trước lần đồng bộ này, dàn ý chạy bằng prompt mới nhưng chưa có heading mẫu.

## Rủi ro

| Rủi ro | Cách giảm |
|---|---|
| Nhiều mục hơn nên nhiều lượt gọi AI khi viết bài (mỗi mục một lượt) | Giới hạn 1–3 H2 có H3 cho bài 1.200 từ; tổng số từ không đổi |
| Bài cũ của Hupuna có heading dở hoặc sai chính tả | Làm sạch ở T3; prompt nói rõ không học heading sai quy tắc |
| Bài mới giống khung bài đã đăng | Prompt cấm chép; tiêu chí 4 kiểm tra |
| Model nhỏ (Haiku) viết H2 cha lặp nội dung H3 | T12 báo rõ mục cha chỉ viết đoạn dẫn |
| Người khác trong team đồng bộ catalog bằng code cũ làm mất `headings` trong DB dùng chung | Thiếu mẫu thì vẫn chạy; đồng bộ lại bằng code mới là có |
| Dự toán lô tăng nên lô nhiều chủ đề có thể vượt trần `maxBatchCost` sớm hơn | Đúng với chi phí thật; báo người dùng trong tổng kết |
| T7, T8 chạm phần luật và prompt đối thủ dùng chung | Thay đổi nhỏ, báo tuanbao205 trước khi gộp nhánh |

## Kết quả

- Hoàn thành T1–T18 theo thứ tự trên nhánh `fix/pipeline-images-races`, ở mức kiểm chứng nhẹ. Giữ các thay đổi có sẵn trong mục Ràng buộc. Không commit.
- Catalog API lưu H2/H3 từ WordPress và phục vụ `GET /catalog/outlines`. Writer lấy tối đa ba bài mẫu, lọc bài nguồn, tôn trọng tùy chọn H3 và dùng `tagged()`. Đã nới OL-13, cập nhật prompt, giới hạn phần viết của H2 cha và nâng trần dàn ý lên 3.500 token.
- Giới hạn lô live là 12 mục ở Writer và API. Chủ đề chưa có dàn ý được dự toán tối đa 15 lượt viết mỗi giọng, cộng một lượt lập dàn ý cho chủ đề. Lô có thể chạm `maxBatchCost` sớm hơn.

**File đã sửa**

- API Catalog và DB gồm `catalog.controller.ts`, `catalog.service.ts`, `catalog.service.spec.ts`, `woo.ts`, `woo.spec.ts`, `match-posts.ts`, `collections.ts` và bốn file mới `post-headings.ts`, `post-headings.spec.ts`, `match-outlines.ts`, `match-outlines.spec.ts`.
- Luật và đối thủ gồm `outline.rules.ts`, `outline.rules.spec.ts`, `rule-registry.ts`, `reference-outline.md` và `2026-12-03-ai-rules-design.md`.
- Writer gồm `outline_service.py`, `be_client.py`, `draft_service.py`, `planner.md`, `task-outline.md`, `task-section.md`, `fakes.py`, `test_outline.py`, `test_be_client.py`, `test_draft.py` và `test_prompt_contract.py`. T1 đưa `models.py` và `llm.py` về bản đã commit và xóa `task-headings.md`. Câu T14 yêu cầu trong `task-outline-edit.md` đã có sẵn.
- Viết theo lô gồm `topic_prepare_service.py`, `test_topic_prepare.py`, `batches.service.ts` và `batches.spec.ts`. Đã cập nhật checklist và ghi kết quả tại đây.

**Kiểm chứng T18**

| Lệnh | Kết quả cuối |
|---|---|
| `npm run build:shared` | Đạt |
| `npx tsc --noEmit` | Đạt |
| `npx jest src/core/catalog src/core/rules src/modules/competitor-research src/modules/writing-batches` | 52 suite, 647 test đạt |
| `npx eslint src/core/catalog/post-headings.ts src/core/catalog/post-headings.spec.ts src/core/catalog/match-outlines.ts src/core/catalog/match-outlines.spec.ts` | Đạt |
| `.venv/Scripts/python.exe -m pytest -q -p no:cacheprovider tests/test_outline.py tests/test_be_client.py tests/test_prompts.py tests/test_prompt_contract.py tests/test_draft.py tests/test_topic_prepare.py` | 134 test đạt, một cảnh báo deprecation OpenTelemetry từ FastAPI |

Lượt đầu phát hiện lỗi cú pháp ở spec parser và thiếu dữ liệu thiết lập ở các test rewrite và live batch. Đã sửa và chạy lại bốn lệnh T18 bị ảnh hưởng. Đối chiếu diff chỉ có file theo kế hoạch và các thay đổi có sẵn. `git diff --check` đạt.

**Việc còn dở**

- Kiểm tra bài mẫu trên REST công khai và đánh giá sáu dàn ý bằng AI thật thuộc phần review trong kế hoạch. Catalog cần đồng bộ lại sau khi cập nhật API và Writer thì dữ liệu heading mẫu mới có mặt.

## Vướng mắc

Không còn vướng mắc ở mức kiểm chứng nhẹ. Đợt kiểm chứng này dùng MongoDB trong bộ nhớ và test double cho Writer.

## Review của Claude (2026-12-19)

T1–T18 đúng kế hoạch, lệnh kiểm chứng chạy lại đều đạt. Thử bằng 919 bài thật và AI thật lộ ra các điểm sau, Claude đã sửa trực tiếp:

- **T5 chọn sai bài mẫu** (lỗi của kế hoạch): "màng pe" ra bài ống giấy và trang địa chỉ. `matchOutlines` giờ yêu cầu tên sản phẩm đứng liền nhau trong tiêu đề, bài có heading mở đầu bằng tên đó, và loại trang địa phương.
- **Thiếu H3:** thêm `ST-05` (mức W) trong `style.py`, đưa vào vòng tự sửa dàn ý; bổ sung `task-outline.md` và `task-outline-fix.md`.
- **Dàn ý dừng sau một mục:** thêm `ST-04` (mức B).
- **AI bỏ sót `focusKeyword`:** trường này không còn bắt buộc vì `_doc` luôn ghi đè bằng từ khóa của bài.

Kết quả thử cuối: 8 dàn ý (4 từ khóa), không lỗi, 5 dàn ý có H2 tách từ 2 H3. Chưa đạt tiêu chí 4 ở phần "cả 6 dàn ý đều có H3"; chờ người dùng quyết định.
