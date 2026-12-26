# CLAUDE.md

Context cho Claude Code khi làm việc trong repo này. Đọc hết file trước khi code.

## Dự án là gì

Tool SEO nội bộ cho Hupuna (công ty bán bao bì: hộp carton, băng keo, màng PE...). Người dùng là team marketing. Tool đi từ vài từ khóa gốc tới danh sách bài nên viết, rồi tới từng bài viết chuẩn SEO.

- Tool CHỈ hỗ trợ viết bài. KHÔNG đăng bài, KHÔNG sửa bài trên WordPress. Ngoại lệ 2026-12-26: khi người dùng bấm nút, tool thêm ảnh của bài vào Thư viện WordPress, gửi thẳng từ trình duyệt bằng mật khẩu ứng dụng của họ (chỉ lưu ở trình duyệt, không qua máy chủ của tool). Bài được xuất ra để marketing tự dán vào WordPress.
- Website công ty chạy WordPress + plugin Rank Math.
- Hiện là dự án cá nhân của một intern, làm để trình bày. Ưu tiên ra được bài viết chuẩn SEO trước, các phần khác sau.
- Ngôn ngữ nội dung: tiếng Việt. Thị trường: Google Việt Nam (gl=vn, hl=vi). Bước đọc bài top tra thêm Google tiếng Anh để đọc nguồn nước ngoài (2026-12-25); bài viết ra vẫn là tiếng Việt.
- Giao diện: đọc `docs/design/README.md` trước khi làm hoặc sửa bất cứ thứ gì người dùng nhìn thấy. `apps/web/src/app/_utils/ui-standard.test.ts` chặn màu thô và trang bị bó hẹp.

## Stack

- Frontend: Next.js (App Router) + TypeScript. Deploy Vercel (gói Hobby trong giai đoạn cá nhân).
- Backend: Nest.js + TypeScript, chạy local trên máy dev.
- Job queue: BullMQ + Redis. Mọi việc lâu (lấy SERP hàng loạt, đọc trang đối thủ, gọi AI viết bài) chạy dưới dạng job nền, FE theo dõi tiến độ.
- FE gọi BE qua Cloudflare Tunnel. Hiện dùng Quick Tunnel (URL đổi mỗi lần chạy, `npm run tunnel` tự cập nhật Vercel); chuyển sang named tunnel khi có tên miền.
- Trình duyệt không gọi BE trực tiếp: Next.js proxy ở server (`/api/be/*`). BE tắt CORS, bảo vệ bằng API key.
- Đăng nhập đã viết sẵn nhưng đang tắt (`AUTH_ENABLED`). Tích hợp khi có nhiều người dùng.
- Database: MongoDB Atlas dùng chung cho cả team, driver `mongodb`. Monorepo npm workspaces: `apps/web`, `apps/api`, `packages/shared`.

## Nguồn dữ liệu

| Nguồn | Dùng để | Cách lấy |
|---|---|---|
| WordPress REST API công khai | Danh sách bài, trang, sản phẩm đang có (chống viết trùng, keyword map) | `GET /wp-json/wp/v2/posts`, `/pages`... chỉ đọc, không auth |
| Plugin "API Sản phẩm" của website | Catalog: tên, quy cách, mô tả (giữ dòng bảng), giá, focus keyword và noindex của Rank Math | `GET /wp-json/sp-api/v1/products?full=1`, khóa `SITE_PRODUCT_API_KEY` trong `.env` (chỉ backend), chỉ đọc, không bao giờ ghi |
| Trang sản phẩm trên website | Catalog dự phòng khi chưa có khóa: tên, quy cách, thông số, công dụng (không có giá) | WooCommerce Store API công khai, lọc link theo sitemap |
| SERP API (Geekflare) | Top Google cho bước đọc đối thủ (bước 8–9). Nghiên cứu từ khóa không tra | API key, cấu hình qua env |
| Trang đối thủ | Heading, độ dài, nội dung bài top | Fetch + parse HTML trang công khai |
| Google Keyword Planner | Lượt tìm ước tính (dạng khoảng) | Người dùng upload file CSV, không bắt buộc |
| Folder chung (chưa làm, spec riêng) | File, tài liệu nội bộ team đẩy vào để tool tham khảo | Đọc thư mục dùng chung |
| LLM API (hiện dùng OpenCode Go, model chọn theo tác vụ; adapter để đổi provider) | Lọc, phân cụm, phân tích đối thủ, dàn ý, viết, biên tập | API key qua env. Viết lớp adapter để đổi provider dễ |

Không scrape trang kết quả Google trực tiếp (vi phạm ToS, bị chặn). Luôn đi qua SERP API. Ngoại lệ duy nhất (chốt 2026-12-05, chấp nhận rủi ro bị chặn): endpoint gợi ý tìm kiếm của Google và DuckDuckGo, gọi qua `apps/api/src/core/search/suggest.client.ts`.
Không dùng Google Search Console, Ahrefs (đã bỏ khỏi phase 1).

## Luồng phase 1: 13 bước, 3 giai đoạn

### A. Nghiên cứu từ khóa
1. **Chuẩn bị dữ liệu nền**: lấy bài/trang/sản phẩm từ WordPress, crawl trang sản phẩm thành catalog. Lưu lại.
2. **Thu thập từ khóa**: input 1 đến 5 seed keyword + nhóm sản phẩm. Lấy gợi ý tìm kiếm miễn phí (Google, DuckDuckGo, Keyword Tool). AI sinh thêm biến thể từ catalog (giá, nơi mua, so sánh, khu vực, quy cách). Gắn volume nếu Keyword Tool hoặc file Keyword Planner có. Không gọi nguồn tính phí.
3. **Lọc** (duyệt tùy chọn): chuẩn hóa không dấu/sai chính tả, bỏ từ chứa tên đối thủ, bỏ volume quá thấp. AI so với catalog để loại từ không liên quan, trả về confidence. UI chỉ cần hiện các từ confidence thấp.
4. **Phân cụm + intent** (duyệt tùy chọn): AI gom các từ đã giữ theo nghĩa và ý định tìm kiếm (tối đa 300 từ một lượt), đặt tên cụm, chọn head keyword (từ có volume lớn nhất, không có thì AI chọn), gán intent (informational / commercial / transactional / navigational), ghi lý do và đánh dấu từ AI chưa chắc. Không tra Google, không có vị trí hiện tại của website (chốt 2026-12-09).

### B. Lập kế hoạch
5. **Keyword map** (duyệt tùy chọn): mỗi cụm gắn đúng một trang. AI ghép cụm với bài cũ (từ WordPress) kèm lý do, hoặc đề xuất trang mới.
6. **Chấm ưu tiên**: theo volume và giá trị sản phẩm. AI viết một dòng lý do mỗi cụm. Người dùng kéo đổi thứ tự, chọn cụm để viết.

### C. Viết bài
7. **Bắt đầu bài**: chọn cụm (head = từ khóa chính, còn lại = từ khóa phụ) HOẶC gõ thẳng một từ khóa (bỏ qua A, B). Lấy thông số sản phẩm liên quan từ catalog. Cảnh báo nếu WordPress đã có bài tiêu đề gần giống.
8. **Dữ liệu Google cho bài**: gọi SERP API (có cache). Xác định kiểu bài (blog hay trang sản phẩm) từ dạng trang top. PAA/related thành từ khóa phụ.
9. **Đọc đối thủ** (làm lại 2026-12-25, `reading.service.ts`): đọc hết nội dung các bài top (tối đa 12 bài Việt), rồi AI đặt câu tìm liên quan để tra và đọc thêm tối đa 8 nguồn nước ngoài, trang của tổ chức tiêu chuẩn, nhà nước, trường đại học được chọn trước. AI ghi ý chính và thông số có câu trích của từng bài, sau đó tổng hợp: ý phải có, ý để hơn đối thủ, điểm mới bài tiếng Việt chưa nói (`updates`, chỉ giữ khi có nguồn nước ngoài hoặc chính thống và mọi con số có trên trang đó), chỗ các bài nói khác nhau. Kết quả lưu ở `competitor_readings` và đi vào dàn ý, bài viết. Nội dung đối thủ là tài liệu nền, không phải bằng chứng cho điều nói về Hupuna.
    - Phân loại, rút từ khóa và so với Hupuna chạy song song với đọc bài top; ghi chú bài Việt bắt đầu ngay trong lúc tìm nguồn nước ngoài.
    - Trang `/pipeline`, tab "Từ khóa đã nghiên cứu": gõ từ khóa là chạy một mạch bước 8 tới dàn ý (mặc định, chờ duyệt) hoặc viết luôn cả bài.
    - Trang Viết bài mới (`/writing/new`) cũng đọc bài top trước khi lập dàn ý (ô "Đọc bài top", bật sẵn, tắt được; không áp dụng khi viết lại bài cũ).
    - Từ khóa đã đọc trong 30 ngày thì dùng lại kết quả đó, người dùng bỏ chọn được để đọc lại. Độ dài mặc định "Theo bài top" (trung vị các bài Việt, trong khoảng của khung bài); từ khóa phụ lấy thêm tối đa 15 từ của bài top. Nhóm sản phẩm không bắt buộc (`groupId` 0).
    - Dàn ý AI lập được code chỉnh số từ các mục cho khớp độ dài đã chọn (`fit_lengths`). Lượt đối chiếu cuối (`factcheck`) so cả với nguồn đã đọc, chỉ cho kiến thức chung; số trong nguồn đó không được gán cho sản phẩm Hupuna.
    - Bài và trang nội bộ chỉ được dẫn tới khi chung ít nhất hai chữ có nghĩa với một từ khóa của bài (`same_topic`).
    - **Không bao giờ gắn link Wikipedia** vào bài hay mục Nguồn tham khảo (người dùng yêu cầu 2026-12-26); vẫn được đọc để lấy thông tin. Chặn ở `encyclopedia.py`, bài đã lưu từ trước cũng được bỏ link khi đọc ra. Tác giả ảnh từ Wikimedia Commons vẫn ghi vì giấy phép bắt buộc.
10. **Dàn ý** (duyệt tùy chọn): AI đề xuất title, meta description, H2/H3, từ khóa phụ cho từng mục, điểm khác biệt. AI tự soát đủ ý bắt buộc từ bước 9. Trả 3 phương án title.
    - **Khung bài**: 9 khung theo kiểu bài (danh mục, một sản phẩm, đặt sản xuất, báo giá, ứng dụng theo ngành, so sánh, hướng dẫn, kiến thức, tra cứu) ở `apps/writer/writer/article-frames.json` và `prompts/frames/*.md`. Code chọn khung theo từ khóa và kiểu trang (`templates.py`, `packages/shared/src/article-frames.ts` dùng cùng file mẫu câu, sửa một bên phải sửa bên kia); người dùng đổi được ở form (`style.frame`). Độ dài "Theo bài top" nằm trong khoảng của khung.
    - **Phiếu sản phẩm**: mỗi loại hàng có thông số phải nêu, câu khách hay hỏi, điều không được viết sai (`product-sheets.json` là bản có sẵn). Chọn theo tên gọi có trong từ khóa. Phiếu không chứa giá trị hay giá của một sản phẩm; giá trị lấy từ website hoặc thông tin người dùng điền.
    - Sửa, thêm, xóa khung và phiếu ở trang `/templates` (collection `writer_templates`); loại hàng mới không cần sửa code.
11. **Viết bài**: AI viết các mục song song theo dàn ý, mỗi mục chỉ nhận phạm vi của nó. Viết xong, code chấm rule ngay, rồi một lượt AI rà cả bài (lặp ý, lạc đề, dài dòng, mâu thuẫn, thiếu ý) đưa ra đề xuất để người dùng nhận hoặc bỏ.
12. **Kiểm tra onpage**: rule engine (code, không phải AI) chấm checklist bên dưới. Mức H chặn duyệt (người dùng cho qua được, kèm lý do), mức W là gợi ý. WR-62, WR-85, WR-92 (số đo, phần trăm, tên quy chuẩn) nói rõ điều đó có trong nguồn đã đọc hay chưa thấy ở nguồn nào; chỗ chưa có nguồn hiện trước trong "Cần xác nhận trước khi đăng". Mục dài hơn dàn ý từ 1,3 lần thì AI rút gọn một lượt (tối đa 5 mục), chỉ nhận bản ngắn hơn mà còn đủ bảng, từ khóa và số liệu. Người dùng bấm "AI sửa" thì AI đề xuất sửa riêng đoạn lỗi. AI viết thêm FAQ (từ PAA) và alt ảnh. Từ khóa để tra (mã, ký hiệu, tiêu chuẩn, các loại…) dùng khung "bài tra cứu" trong `planner.md`, dài 3.000–3.500 từ, giải thích từng nhóm; mẫu là hupuna.com/ma-fefco do người dùng chọn. Bài kiến thức luôn khép lại bằng Kết luận, Câu hỏi thường gặp và Nguồn tham khảo (khối cuối do code dựng, chỉ hiện khi có dữ liệu). Không xuất "Bài viết liên quan" vì giao diện hupuna.com tự hiện mục đó; link nội bộ nằm trong câu của thân bài, ưu tiên trang sản phẩm hợp chủ đề (từ khóa không có trang nào khớp, như "mã FEFCO", thì dẫn tới món mà heading gọi tên), và AI được đọc nội dung thật của trang sẽ link tới (`site_pages.py`) để không viết trái. AI chấm kỹ (judge) chỉ chạy khi người dùng bấm.
13. **Duyệt và xuất** (BẮT BUỘC có người duyệt): người dùng sửa, duyệt. Xuất HTML giữ heading + title SEO, meta description, focus keyword để dán vào Rank Math. Phần Đăng bài xếp theo thứ tự làm trong WordPress (trình soạn Cổ điển): tiêu đề và slug, nội dung (bài có ảnh hoặc HTML đầy đủ), ô Rank Math (1 từ khóa chính và tối đa 4 từ phụ có dùng nhiều nhất trong bài), schema FAQ, rồi gắn link từ bài cũ (`inbound`) và bài cùng cụm trong tool (`cluster`). AI đưa vài phương án title/meta và gợi ý ảnh cần chụp.
    - Màn hình viết bài có ba bước (chốt lại 2026-12-25): **Duyệt dàn ý** (AI lập dàn ý rồi dừng, người dùng sửa và bấm "Duyệt và viết bài"), **Viết bài** (AI viết, kiểm tra, tự sửa) và **Đọc và xuất** (bài, điểm cần kiểm, ảnh, nút "Duyệt và copy"). Mặc định luôn chờ duyệt dàn ý; "Viết luôn, bỏ qua duyệt dàn ý" (`POST /writing/articles/{id}/write`) chỉ là lựa chọn phụ. Kiểm tra chi tiết và lịch sử nằm trong menu nâng cao.

Hai chế độ chạy: chạy một mạch A tới C (AI tự quyết ở bước 3, 4, 5, 10, lưu lý do), hoặc chỉ chạy C từ bước 7.

## Checklist onpage (bước 12)

- Title 50 đến 60 ký tự, từ khóa chính ở đầu title
- Meta description khoảng 150 ký tự (120 đến 160), có từ khóa chính
- Từ khóa chính xuất hiện ở đoạn mở đầu và đoạn kết
- Có đúng một H1; H2/H3 đúng thứ bậc
- Ảnh có alt
- Không chứa từ cấm (danh sách cấu hình được)
- Link (chốt 2026-12-11): ba luật mức W, không chặn duyệt: ít hơn 3 link nội bộ (WR-69), một URL lặp (WR-70), anchor chung chung như "tại đây" (WR-71). Từ 2026-12-23, khi AI viết xong một bài, link nội bộ có anchor rõ nghĩa (từ 3 từ, nói đúng chủ đề trang đích, khác từ khóa chính) được gắn sẵn và gỡ được; các link còn lại vẫn là gợi ý. Chỉ tính link còn hiệu lực (anchor vẫn nằm trong mục).

- Đối chiếu Rank Math trên bài đã viết (2026-12-23): WR-89 title, meta, slug, heading; WR-91 đoạn tối đa 120 từ. Đổi 2026-12-25: phần Đăng bài chấm đủ các bài kiểm của Rank Math theo đúng ngưỡng của họ (`rankMathChecks`), title đầu tiên nên có con số thật. Vẫn không ép: power word, cảm xúc, viết dài tới 2.500 từ cho đủ điểm, vì dễ thành giật tít hoặc viết dài cho đủ chữ.
- Mức quan trọng (chốt 2026-12-25): từ khóa chính ở đầu title, trong H1, meta, slug, đoạn mở đầu là phải đạt; H2 có từ khóa, link ngoài, alt, mật độ chỉ cần vừa đủ, không nhồi. Bảng SEO onpage chia hai nhóm này. Viết xong mà đoạn đầu chưa có từ khóa chính thì AI viết lại mở bài một lần.
- Từ khóa gõ sai: `suggestSpelling` (`@seo/shared`) so với cách các bài top viết. Tạo bài từ lượt đọc bài top thì sửa luôn và báo cho người dùng, có nút dùng lại chữ đã gõ; bài cũ thì gợi ý. Đổi từ khóa chính (`PUT /writing/articles/{id}/keyword`) thay cả trong dàn ý, bài và alt ảnh.
- Từ khóa phụ lấy từ bài top phải là cụm tìm kiếm (tối đa 7 từ, không dấu câu), không lấy cả câu tiêu đề của đối thủ.
- Nguồn tham khảo của tổ chức tiêu chuẩn, nhà nước, trường đại học là link dofollow; nguồn khác giữ nofollow.
- Bài mẫu chống tụt chất lượng: `apps/api/src/core/rules/golden/`. Mỗi lỗi mới gặp trong bài thật thì thêm bài đó vào đây cùng luật phải bắt được nó.

## Quy tắc bắt buộc với AI

- Dữ kiện trong bài viết chia 3 mức: (1) kiến thức chung, AI viết tự do; (2) thông số kỹ thuật, được viết nhưng tool tô vàng để người duyệt kiểm lại; (3) giá, cam kết giao hàng, đổi trả, bảo hành, và mọi điều nói riêng về Hupuna: chỉ lấy từ ô "Thông tin của Hupuna" và thông tin công ty (gồm ô "Bảng giá, quy cách, chính sách" dùng chung cho mọi bài, `CompanyInfo.facts`), thiếu thì ghi `[CẦN BỔ SUNG: …]`. Ngoại lệ chốt 2026-12-15: giá có thể lấy từ giá sản phẩm trên website (plugin API sản phẩm, đi vào khối "Sản phẩm trên website Hupuna" của `<thong_tin_hupuna>`), gồm cả bảng giá theo quy cách trên trang sản phẩm, ghi là giá tham khảo kèm đúng tên sản phẩm và quy cách; mọi điều khác về Hupuna vẫn chỉ từ ô thông tin. Không bao giờ bịa lượt tìm.
- Catalog chỉ là tài liệu tham khảo: có thể thiếu hoặc thừa, không bắt bài viết phải trích nguồn theo catalog.
- Mọi quyết định tự động của AI (lọc, phân cụm, keyword map, ưu tiên) phải lưu kèm lý do để hiện trên UI.
- Output của LLM luôn yêu cầu JSON theo schema, validate (ví dụ zod) trước khi dùng. Retry khi parse lỗi.
- Prompt để trong file riêng (ví dụ `prompts/`), không viết cứng rải rác trong code.
- Dùng prompt caching / batch khi provider hỗ trợ để giảm chi phí.

- Bộ máy RULE ở `apps/api/src/core/rules` (luật code, judge, vòng sửa), lớp gọi AI ở `apps/api/src/core/llm` (OpenCode Go trước, rồi Claude, Gemini, Groq, OpenRouter; bên nào trống key thì bỏ qua). Mọi bước có AI phải gọi qua `AiCallService` và `runWithFixes`, prompt để ở `apps/api/prompts/`. Thử bộ rule: `POST /rules/check`. Đo judge: `npm run judge:eval -w @seo/api`.
- Ngoại lệ: plugin "Trợ lý riêng" (`apps/api/src/plugins/claude-cli`, trang `/my-assistant`) gọi Claude Code trên máy chạy API bằng gói thuê bao của một người, không đi qua `AiCallService`. Không nối nó vào luồng chung của team; lý do ở README của plugin. Thêm route vào API hoặc Writer thì phải khai quyền cho Claude trong `tools/actions.ts` của plugin (hoặc `NOT_OFFERED`), không thì test báo lỗi. Cách làm: `docs/quyen-cho-claude.md`.
- Gọi Claude của chủ tool: phần giống nhau giữa các lần gọi (luật viết, tài liệu, ghi chép bài top, dàn ý) gửi ở `system`, phần riêng của từng việc gửi ở `prompt`. Claude Code chỉ giữ lại `system` giữa các lần gọi, nên để dữ liệu chung trong `prompt` là tính đủ lượt mỗi lần. Đoạn trích đã có ở phần chung thì chỉ nhắc tên (`excerpt_once`).
- Giai đoạn C nằm ở `apps/writer` (Python, FastAPI, OpenCode Go, model theo tác vụ trong `apps/writer/.env.example`, collection `writer_*` trong MongoDB); Nest chuyển tiếp `/writing/*`. Phần chấm vẫn ở Nest: writer gọi `/rules/check-outline` và `/rules/check`. Spec: `docs/superpowers/specs/2026-12-08-writing-architecture-v2-design.md`.
- Mọi bước có AI phải đi qua bộ RULE: `docs/superpowers/specs/2026-12-03-ai-rules-design.md` (bản nháp, chờ duyệt). Làm feature này sau base, trước giai đoạn C.

## Cấu trúc code (2 người làm)

- `apps/api/src/core`: phần dùng chung. `apps/api/src/modules/keyword-research` (bước 2–4) và `modules/competitor-research` (bước 8–9) không import code của nhau; trao đổi qua `ClusterHandoffSchema`.
- Mỗi module có bảng, migration, prompt và schema shared riêng. Chi tiết: `docs/lam-viec-2-nguoi.md`.
- SERP (Geekflare, 2 điểm mỗi lượt, lưu 30 ngày) chỉ còn bước đọc đối thủ dùng. Không tra khi người dùng chưa duyệt số lượt. Bước đọc bài top thêm 3 lượt nước ngoài mỗi từ khóa, và tối đa 2 lượt tiếng Việt khi đọc được dưới 4 bài Việt.

## Quy ước sửa kết quả AI

- Mọi kết quả AI đều sửa được: từ khóa, cụm, head keyword, keyword map, thứ tự ưu tiên, dàn ý, bài viết.
- Lưu cả bản AI gốc (kèm lý do) và bản người sửa, cùng `editedBy`, `editedAt`. Dùng `Editable<T>` và `effective()` từ `@seo/shared`.
- UI: mục đã sửa có nhãn "đã sửa" và nút quay về bản AI.
- Chạy lại một bước khi đã có chỉnh sửa: hỏi xác nhận trước khi ghi đè, nói rõ bao nhiêu mục sẽ mất.

## Ngoài phạm vi phase 1 (đừng làm trừ khi được yêu cầu)

- Đăng bài hoặc ghi vào WordPress, trừ thêm ảnh vào Thư viện khi người dùng bấm nút
- Theo dõi thứ hạng hằng tuần, content decay
- Topical map, sitemap
- Backlink về website (offsite). Gợi ý link nội bộ và link ngoài trong bài đã nằm trong phạm vi từ 2026-12-11: sau khi viết, tool gắn sẵn link nội bộ chắc chắn đúng, người dùng nhận hoặc bỏ từng đề xuất còn lại; link lưu riêng cạnh bài (`DraftDoc.links`), chỉ ghép vào HTML khi xuất. Link ngoài chỉ lấy từ `EXTERNAL_LINKS`. Ngoại lệ 2026-12-25: khối "Nguồn tham khảo" cuối bài tự lấy từ các nguồn đã đọc (nofollow, mở tab mới)
- Tự phát hiện và xử lý cannibalization (301, canonical)
- Google Search Console, Ahrefs

## Thuật ngữ

- Seed keyword / từ khóa gốc: từ người dùng nhập ban đầu
- Head keyword: từ khóa chính đại diện một cụm
- SERP: trang kết quả Google; SERP overlap: số URL trùng giữa top 10 của hai từ
- Cụm (cluster): nhóm từ khóa dùng chung một trang
- Keyword map: bảng cụm gắn với trang
- Intent: ý định tìm kiếm
- PAA: People Also Ask, "Mọi người cũng hỏi"
- Catalog: dữ liệu sản phẩm thật (kể cả giá khi lấy qua plugin API sản phẩm), nguồn duy nhất cho thông số

## Cách làm việc

- Hỏi trước khi chọn thư viện lớn, database, hoặc thay đổi kiến trúc.
- Secret (API key) chỉ để trong `.env`, không commit. Có `.env.example`. Ngoại lệ: key AI nhập ở trang Quản trị AI (`/ai-settings`, cần `ADMIN_PASSWORD`) lưu mã hóa trong collection `settings`; đổi `API_KEY` thì phải nhập lại các key này.
- Làm theo thứ tự ưu tiên: giai đoạn C chạy được với một từ khóa trước, rồi mới tới A và B.
- Viết test cho phần logic thuần: chuẩn hóa URL, phân cụm, rule engine onpage.
