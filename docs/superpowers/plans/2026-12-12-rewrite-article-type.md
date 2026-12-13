# Kiểu bài "Viết lại bài cũ"

Ngày: 2026-12-12. Phạm vi: `apps/writer`, `packages/shared`, `apps/web`. Hai Codex chạy song song: bên backend (writer + shared) và bên web; HỢP ĐỒNG dưới đây là chung, không bên nào được đổi.

## Ý định

Marketing có bài cũ trên website Hupuna, muốn làm mới. Chọn kiểu bài "Viết lại bài cũ", dán link bài. AI đọc bài đó, tra thêm trên web, lập dàn ý dựa trên dàn ý cũ (giữ phần tốt, sửa phần lỗi thời, thêm phần thiếu). Người dùng chỉnh dàn ý, rồi AI viết bài mới từ dàn ý đã chỉnh.

Anti-goal: chép nguyên văn bài cũ; đọc trang không phải của Hupuna (tránh chép bài đối thủ); đổi URL bài cũ; tạo cổng đọc URL tùy ý vào mạng nội bộ.
Non-goal: tự đăng bài; tự 301; so sánh phiên bản cũ mới từng chữ.

## Hợp đồng

### Dữ liệu
- `PageType` = `blog | product | rewrite`.
- Bài có `sourceUrl: string | null` và `source: SourceSnapshot | null`, với `SourceSnapshot = { title: string, metaDescription: string, slug: string, wordCount: number, headings: { level: 2 | 3, text: string }[], fetchedAt: string }`. Văn bản đầy đủ của bài cũ lưu riêng phía writer (`source_json`), KHÔNG trả về web.
- `ArticleCreate`: thêm `sourceUrl?: string | null`. `pageType === "rewrite"` thì `sourceUrl` bắt buộc, phải là http/https hợp lệ, host phải thuộc danh sách cho phép; sai thì HTTP 422 với thông báo tiếng Việt. Các kiểu khác bỏ qua `sourceUrl`.
- `ArticleTypeBody` (PUT `/writing/articles/{id}/type`): thêm `sourceUrl?: string | null` với cùng luật.
- `ArticleDetail`: thêm `sourceUrl`, `source`.

### API mới
`POST /writing/rewrite/preview` body `{ url: string }` trả `{ title, slug, metaDescription, wordCount, headings: [{level, text}], suggestedKeyword: string }`. Lỗi: 422 `{ detail: "<tiếng Việt>" }` cho URL sai, host không được phép, không tải được, trang không đọc được nội dung, trang quá lớn.

### Luồng
`outline/generate` của bài `rewrite`: (1) nếu chưa có hoặc `sourceUrl` đổi thì đọc bài cũ (sự kiện tiến độ "Đang đọc bài cũ…"), lưu `source_json`; (2) tra web bằng `research_service` (mở rộng nhận thêm bài cũ làm ngữ cảnh) (tiến độ "Đang tra cứu thông tin mới…"); (3) lập dàn ý (tiến độ như cũ). Dàn ý giữ slug của bài cũ làm mặc định. Sau đó người dùng chỉnh dàn ý và viết bài bằng luồng sẵn có.

## Backend (writer + shared)

1. `packages/shared`: cập nhật schema (`PageTypeSchema`, `ArticleCreateSchema`, `ArticleDetailSchema`, thêm `SourceSnapshotSchema`, `RewritePreviewSchema`), fixture `writing-detail.json` và test hợp đồng.
2. `writer/models.py`, `store.py`: cột `source_url TEXT`, `source_json TEXT` (migration thêm cột nếu thiếu, giá trị rỗng là NULL, đọc không được lỗi khi NULL như bài học lần trước); `views.py` trả `sourceUrl`, `source` (không kèm văn bản đầy đủ). `duplicate` nhân cả `source_url`, `source_json`.
3. `writer/source_reader.py` (mới): `read(url) -> {snapshot, text}`.
   - Chỉ nhận http/https. Host phải nằm trong `settings.rewrite_allowed_hosts` (chuỗi phân tách bằng dấu phẩy; rỗng thì chỉ cho host của `SITE_URL` nếu writer có biết, nếu không có thì host của `BE`/cấu hình `SITE_URL` trong `.env.example` mặc định `hupuna.com` và cho cả `www.`). Đề phòng SSRF: sau khi phân giải DNS, từ chối địa chỉ loopback, private, link-local, multicast, reserved (cả IPv6); không theo chuyển hướng tới host khác danh sách; tối đa 3 lần chuyển hướng; timeout 15 giây; tải tối đa 2 MB; chỉ nhận `text/html`.
   - Trích xuất bằng thư viện chuẩn (`html.parser`) hoặc thư viện đã có sẵn trong `pyproject.toml`; KHÔNG thêm dependency. Lấy `<title>`, meta description, slug từ đường dẫn, H1–H3 theo thứ tự trong vùng nội dung chính (`<article>`, `<main>` hoặc khối nội dung lớn nhất), văn bản thuần (bỏ script, style, nav, footer, menu, bình luận), đếm từ. Văn bản đưa cho AI tối đa 12.000 ký tự.
   - `suggestedKeyword`: lấy từ title, bỏ phần sau dấu `|`, `-`, `–`, rút còn tối đa 6 từ, chữ thường. (AI không cần cho bước xem trước, để xem trước nhanh.)
4. `routes_articles.py`: `POST /rewrite/preview` (route mới trong router `/writing`), nhận và kiểm lệnh như mô tả; `create`, `PUT /type` kiểm luật `sourceUrl`; lỗi 422 bằng `ApiError` hiện có.
5. `outline_service.py`: nhánh `rewrite` như phần Luồng; `research_service.py`: nhận `source` làm ngữ cảnh (prompt `task-research.md` thêm khối "bài cũ cần làm mới": các heading cũ, ngày bài, tìm thông tin mới, số liệu đổi, ý còn thiếu, ý đã lỗi thời). `brief.py` và `context.py`: đưa heading cũ vào brief (`<bai_cu>`) cho bước dàn ý.
6. Prompt mới/sửa: `task-outline.md` (hoặc planner) có khối "Viết lại bài cũ": dàn ý phải dựa trên `<bai_cu>`: giữ mục còn đúng, sửa mục lỗi thời, thêm mục còn thiếu, giữ slug; mỗi mục ghi trong `angle` là "Giữ", "Sửa" hay "Mới" cộng một câu lý do. `task-section.md`/`writer.md`: bài viết lại không chép câu nào từ bài cũ, viết bằng lời mới, giữ ý đúng, cập nhật số liệu theo `<tham_khao>`; thông tin về Hupuna chỉ từ phần thông tin công ty như mọi bài khác (kiểu này CÓ dùng dữ liệu công ty, trừ khi bật `researchMode`).
7. Rule: gọi BE với `pageType` `blog` khi bài là `rewrite`.
8. Cấu hình: `REWRITE_ALLOWED_HOSTS=` và `SITE_URL=https://hupuna.com` trong `config.py`, `.env.example`.
9. Test: `source_reader` (HTML mẫu, các lỗi, chặn host lạ, chặn IP nội bộ kể cả qua DNS giả và chuyển hướng, quá lớn, không phải HTML), route preview, create/PUT type kiểm luật, migration và đọc NULL, luồng outline rewrite với httpx/LLM giả (thứ tự sự kiện tiến độ), duplicate, hợp đồng. Toàn bộ `python -m pytest` ở `apps/writer`, build và test `packages/shared` qua.

## Web

Sửa `apps/web` theo hợp đồng; không đụng `apps/writer`, `packages/shared` (nếu schema chưa có thì khai tạm ở web kèm TODO).
1. `ARTICLE_TYPES` (mảng đang có) thêm thẻ thứ ba: "Viết lại bài cũ" kèm mô tả một dòng ("Dán link bài đã đăng. AI đọc, tra thêm, lập dàn ý mới để bạn chỉnh rồi viết lại."). Hiển thị ba thẻ gọn trong một hàng.
2. Khi chọn "Viết lại bài cũ": hiện ô "Link bài cần viết lại" (bắt buộc, kiểm http/https, báo lỗi tiếng Việt ngay dưới ô) và nút "Đọc link" có spinner. Bấm "Đọc link": gọi `POST /writing/rewrite/preview`, hiện thẻ xem trước (tiêu đề, số từ, danh sách heading gập được) và điền từ khóa chính gợi ý nếu ô đang trống (người dùng sửa được). Lỗi 422 hiện đúng thông báo của server kèm "Thử lại". Chưa "Đọc link" thành công thì vẫn cho tạo bài nhưng nút "Tạo bài" kèm gợi ý "Nên đọc link trước để kiểm tra"; không chặn.
3. Gửi `sourceUrl` khi tạo bài; bài `rewrite` bỏ ô nhóm sản phẩm không cần thiết như hiện có khi `researchMode`, còn lại giữ nguyên (kiểu này dùng dữ liệu công ty).
4. Trang bài chi tiết: thẻ Brief của bài `rewrite` hiện khối "Bài cũ" (tiêu đề, link mở tab mới, số từ, danh sách heading cũ gập được, ngày đọc). Bộ đổi kiểu bài (đã có, gọi `PUT /type`) hỗ trợ kiểu thứ ba và ô link. Bước tạo dàn ý hiện tiến độ có spinner với đúng các dòng "Đang đọc bài cũ…", "Đang tra cứu thông tin mới…", "Đang lập dàn ý…" (lấy từ sự kiện tiến độ của server, không đặt cứng nếu server đã gửi chữ). Trong trình sửa dàn ý, nhãn "Giữ/Sửa/Mới" ở đầu `angle` của mục hiện thành huy hiệu nhỏ (Giữ: xanh lá, Sửa: vàng, Mới: xanh dương), phần còn lại của `angle` vẫn sửa được như thường.
5. Nhãn kiểu bài ở danh sách bài và các nơi khác hiện tiếng Việt ("Viết lại bài cũ"), không hiện giá trị `rewrite`.
6. Test cho phần logic thuần (kiểm URL, tách nhãn Giữ/Sửa/Mới khỏi `angle`, gợi ý từ khóa); `npx tsc --noEmit`, `npm run lint`, `npm test` qua. Không chạy `npm run build`.

## Cách làm
Surgical, không thêm dependency, không commit. Chữ giao diện tiếng Việt ngắn tự nhiên.
