# Báo cáo triển khai & xử lý lỗi thực tế: Nghiên cứu đối thủ & Kiểm thử Rule (2026-12-09 → 2026-12-11)

## Kết luận

Toàn bộ luồng **Nghiên cứu đối thủ theo Sitemap**, **bộ lọc rác đa lớp cho tiếng Việt (kèm lọc địa điểm cục bộ & Rule `CO-07`)**, **tách `Title SEO`/`H1`**, **đồng bộ UI `/research`** và **Trợ lý kiểm thử Rule (`/rules`)** đã hoàn thiện, chạy ổn định trên môi trường local (Web `:3000`, API `:4000`, Writer `:4100`, Redis `:6379`) và vượt qua toàn bộ bộ kiểm thử tự động:

- `jest competitor-research rule-registry rule-playground`: **21/21 suites, 120/120 tests PASS**.
- `pytest` (`apps/writer`): **150/150 tests PASS**.
- `npm run typecheck` (`@seo/shared`, `@seo/api`, `@seo/web`): **0 lỗi**.

## Phạm vi commit đã gộp / triển khai

| Ngày | Commit | Nội dung chính |
|---|---|---|
| 2026-12-09 | `b3a7298` | Tổng quan kiểu AIKTP, lấy volume miễn phí, chuỗi tự đánh giá đa AI, bộ lọc thương hiệu đối thủ 3 lớp |
| 2026-12-09 | `839f95e`, `3d0da4f` | Thu gọn thẻ Brief viết bài, làm lại trang `/research` theo bố cục Keyword Explorer |
| 2026-12-10 | `cc2a059` | Luồng Domain → `sitemap.xml` → Trang con, chế độ Domain miễn phí, Hupuna Content Gap, tách `Title SEO`/`H1` |
| 2026-12-10 | `8e95a93` | Tăng `maxOutputTokens` lên `3200` và retry 1 lần khi Groq lỗi schema thoáng qua |
| 2026-12-10 | `99a5485` | Trợ lý kiểm thử Rule dạng chat Hybrid + Auto Stress-Test 5 mẫu trong `/rules` (PR #12) |
| 2026-12-10 | `ddbe083` | Chặn heading popup/form ở crawler, lọc UI boilerplate + chủ đề, tự dọn rác cũ khi trích xuất lại |
| 2026-12-10 | `7a2bb9c` | Chặn nhầm đồng âm bỏ dấu ở slug sitemap và hậu kiểm tiêu đề tiếng Việt có dấu sau crawl |
| 2026-12-10 | `10bdfdb` | Loại tuyệt đối sàn TMĐT/điện máy khỏi cây Sitemap và tự bổ sung SERP khi ít đối thủ trực tiếp |
| 2026-12-11 | *(đợt mới)* | Bổ sung `vn-location.ts` & Rule **`CO-07`** chặn URL/từ khóa/LSI gắn địa điểm cục bộ trừ khi từ khóa gốc yêu cầu |

## Lỗi phát hiện khi chạy thử thực tế và cách đã sửa

| Lỗi gặp trên dữ liệu thật | Nguyên nhân gốc | Cách sửa đã áp dụng |
|---|---|---|
| Từ khóa `hộp carton nắp đối` sinh ra ứng viên rác `Đăng nhập tài khoản`, `Khôi phục mật khẩu` (`H2`, 8 bằng chứng) | `page-fetcher.service.ts` quét `<h1>/<h2>/<h3>` trên HTML thô (dính modal đăng nhập lặp trên 8 trang con); `candidate-extractor.ts` thiếu lọc UI web và cổng liên quan chủ đề | Bỏ `<form>/<dialog>/<nav>/<aside>/<footer>/<header>` trước khi tách heading; thêm `UI_BOILERPLATE_RE` + `buildTopicTokens`; giới hạn điểm lặp từ 1 domain; tự xóa ứng viên rác cũ chưa chỉnh tay khi bấm trích xuất lại |
| Tìm `hộp giấy đựng đồ ăn` ra 2 bài lệch hoàn toàn trên `ketnoiads.com` (*quần jean với giày thể thao*, *ăn bí đỏ giảm cân*) | URL slug không có dấu tiếng Việt khiến `ket-hop` khớp `hộp`, `giay` (giày) khớp `giấy`, `bi-do` (đỏ) khớp `đồ` và vượt ngưỡng khớp 2 từ rời | Thêm bộ khử cụm đồng âm tiếng Việt trong `sitemap-explorer.service.ts`; bắt buộc khớp danh từ chính đứng đầu + bigram/≥ 60% từ cốt lõi; thêm bước hậu kiểm **nguyên dấu tiếng Việt** sau khi crawl để tự loại trang con lệch chủ đề |
| Tìm `Túi chống sốc` chỉ ra 2 kết quả và lọt `shopee.vn` (45.000 URL sitemap), `dienmayxanh.com` | Geekflare trả ít URL organic (còn lại là Shopping/redirect); `pickDirectCompetitorDomains` có nhánh fallback về `all` khi `direct.length === 0` | Xóa nhánh fallback về sàn TMĐT/chuỗi bán lẻ lớn trong `sitemap-explorer.service.ts`; tự động gọi thêm 1 truy vấn mở rộng (`"<từ khóa> giá sỉ"`) ở `serp-discovery.service.ts` khi `< 3` đối thủ trực tiếp |
| Tên công ty đối thủ (`Thành Tâm`, `LefoBox`, `Gumato`, `vietbox.vn`, mục đánh số bài `Top 10 công ty…`) lọt vào từ khóa đề xuất | Trích nguyên heading từ bài roundup và tiêu đề chứa tên thương hiệu | Bổ sung bộ lọc 3 lớp trong `candidate-extractor.ts` (domain slug, pháp nhân, danh sách `competitors` từ `/rules`, CamelCase, bài roundup) và nhắc rõ trong prompt đa AI |
| Trang spam quận/huyện của `inhoahiep.vn` (*Báo giá in hộp giấy… tại TPHCM*, *Bình Chánh*, *Cần Giờ*, *Nhà Bè*) chiếm suất crawl và lọt vào Từ khóa đề xuất | Nghiên cứu đối thủ chưa có bộ lọc địa điểm và rule chặn tương ứng như bên Nghiên cứu từ khóa | Thêm [vn-location.ts](../../../apps/api/src/modules/competitor-research/vn-location.ts) (63 tỉnh/thành + quận/huyện lớn); bỏ qua doorway URL địa phương ở sitemap, lọc ở `candidate-extractor.ts` + `lsi-extractor.ts`; đăng ký Rule **`CO-07`** (mức `B`) trong `review.rules.ts`, `rule-registry.ts`, `rule-playground.service.ts` và cập nhật prompt AI |
| Đánh giá đa AI bị lỗi `groq (lô 2): đầu ra không khớp schema` | `maxOutputTokens: 2200` quá chật khi chấm 6 ứng viên kèm lý do tiếng Việt, dễ bị cắt cụt JSON | Nâng lên `3200` token và thêm 1 lượt retry (`temperature: 0.2`) khi gặp `LlmError('SCHEMA' | 'EMPTY')` |
| `POST /rules/manage/playground/*` báo 404 sau khi code xong | Backend chạy trong terminal bị dừng do lỗi build/chặn antivirus cục bộ nên vẫn phục vụ bản cũ | Xác minh `tsc --noEmit` 0 lỗi, gỡ xung đột antivirus local (`360 Total Security`), khởi động lại đủ 3 service |
| Lệch cấu hình `AUTH_ENABLED=true` (API) vs `false` (Web) khi chạy local | Sửa `.env` nhưng chưa đồng bộ 2 phía và chưa restart server | Đồng bộ `AUTH_ENABLED=false` cho local không đăng nhập, khởi động lại API/Web/Writer và kiểm tra `GET /api/be/competitors/runs` trả `HTTP 200` |

## Lưu ý vận hành & đề xuất tiếp theo

1. **Đặt từ khóa đúng ngữ cảnh ngành bao bì:** Các từ đa nghĩa trên Google VN như `Túi chống sốc` dễ bị sàn TMĐT và chuỗi điện máy hiểu sang *túi chống sốc laptop*. Nên dùng cụm sát sản phẩm Hupuna hơn như `túi xốp hơi chống sốc`, `túi bóng khí chống sốc`, `túi chống sốc đóng hàng`.
2. **Cấu hình provider `hhtechapi.com` trong `apps/api/.env`:** Nếu `OPENCODE_API_KEY` và `CLAUDE_API` đang dùng cùng 1 key trỏ vào `hhtechapi.com`, nên để trống `CLAUDE_API=` để tránh Đánh giá đa AI gọi trùng 2 lần vào cùng 1 máy chủ, đồng thời đảm bảo model `claude-haiku-5-5` đã được mở trong nhóm key đó.
3. **Nên dọn dữ liệu lượt cũ bằng nút có sẵn:** Trên các lượt nghiên cứu đối thủ đã chạy từ trước, có thể bấm **Trích xuất lại từ khóa ứng viên** để bộ lọc mới tự dọn sạch ứng viên rác cũ mà không cần crawl lại từ đầu.
