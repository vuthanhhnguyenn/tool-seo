# Phát triển sản phẩm mới, nghiên cứu từ khóa nhanh hơn, đăng nhập JWT

Ngày 2026-12-06. Ba việc độc lập, làm trên nhánh `feature/research-speed-auth` (tách từ `feature/research-pipeline`). Người dùng đi ngủ và giao làm hết, nên các chỗ đánh dấu **[tự quyết]** là lựa chọn của người làm, chưa được duyệt.

Người viết code: opencode (Sonnet 5.5 qua hhtechapi). Người kiểm tra: Claude Code.

## Ràng buộc chung

- Không thêm dependency npm. JWT ký bằng Web Crypto (HMAC SHA-256).
- Không gọi API thật trong test. Không tốn điểm Geekflare hay tiền DataForSEO.
- Đăng nhập vẫn tắt mặc định (`AUTH_ENABLED`), để web đang chạy trên Vercel không đổi hành vi.
- Mọi bước AI vẫn đi qua `AiCallService` và `runWithFixes`; prompt nằm ở `apps/api/prompts/`.
- Commit dưới tên người dùng, không có dòng Co-Authored-By hay "Generated with". Không push, không deploy.

## 1. Nút "Phát triển sản phẩm mới"

**Mục đích.** Marketing muốn nghiên cứu cả những sản phẩm Hupuna chưa bán, để xem có nên làm hàng mới không. Hiện AI lọc bỏ các từ đó với lý do `khong_ban_san_pham_nay`.

**Hành vi.**
- Form tạo lượt nghiên cứu có ô tick "Phát triển sản phẩm mới", mặc định không tick, kèm một dòng giải thích ngắn.
- Giá trị lưu trên lượt chạy (cột mới `new_product`, boolean, migration riêng của module keyword-research; `RunSchema`/`CreateRunSchema` trong `@seo/shared` thêm `newProduct`).
- Khi bật:
  - Prompt lọc được báo là không loại từ vì công ty chưa bán sản phẩm đó.
  - Rule lọc cấm lý do `khong_ban_san_pham_nay`, giống cách FI-03 cấm `luot_tim_thap`. Các lý do khác (khác ngành, tên đối thủ, trùng biến thể, ý định không phục vụ) giữ nguyên.
  - Prompt AI đề xuất từ được phép đề xuất sản phẩm gần nhóm hàng hiện có nhưng chưa có trong catalog.
  - "Lọc lại" dùng cùng giá trị của lượt chạy.
- Màn hình lượt chạy hiện nhãn "Phát triển sản phẩm mới" khi bật.
- Quy tắc không bịa thông số không đổi: từ khóa sản phẩm ngoài catalog không có thông số nào được tự sinh.

**Test.** Rule lọc từ chối `khong_ban_san_pham_nay` khi bật và chấp nhận khi tắt; schema mặc định `false`; form gửi đúng giá trị.

## 2. Một lượt nghiên cứu chạy nhanh hơn (cách B)

Chưa có số đo của luồng mới. Làm các chỗ chắc chắn đang nối đuôi, kèm ghi thời gian để lần chạy thật sau có số.

- **Ghi thời gian từng bước.** Khi mỗi bước xong (thu thập, lọc, nhóm trước, tra Google, phân cụm), thêm một ghi chú vào lượt chạy dạng `Thời gian: thu thập 12 giây`. Không đổi schema.
- **AI đề xuất chạy song song với gợi ý và Google Ads.** Ba nguồn bắt đầu cùng lúc. AI chỉ nhận từ gốc thay vì danh sách từ đã tìm được **[tự quyết]**; trùng lặp được loại bằng `dedupe` sau khi cả ba xong. Việc đối chiếu từ AI với gợi ý tìm kiếm ("chưa thấy ai gõ" thì vào "Cần xem") giữ nguyên.
- **Lọc bắt đầu sớm.** Khi gợi ý và Google Ads đã lưu, các lô lọc của những từ đó chạy ngay trong lúc AI còn đề xuất. Từ AI được lọc khi tới. Nhóm trước chỉ chạy khi mọi từ đã lọc xong. Thanh % vẫn đi lên, không lùi.
- **Không chia lô bước nhóm trước** **[tự quyết]**: chỉ làm khi số đo cho thấy bước đó chậm, vì chia lô có thể làm cụm kém hơn.
- Giới hạn gọi AI giữ nguyên (30 lượt/phút cho Claude).

**Test.** Bằng AI và nguồn gợi ý giả có độ trễ: tổng thời gian thu thập xấp xỉ nguồn chậm nhất chứ không phải tổng các nguồn; lô lọc đầu tiên bắt đầu trước khi AI đề xuất xong; kết quả cuối (từ, trạng thái, "Cần xem") giống luồng cũ; ghi chú thời gian xuất hiện.

## 3. Đăng nhập JWT, chừa chỗ cho SSO

**Hiện tại.** Web có đăng nhập email + mật khẩu (danh sách `AUTH_USERS` trong env), cookie `seo_session` dạng tự chế có chữ ký HMAC. BE chỉ kiểm API key và tin header `x-user-email` từ proxy.

**Thay đổi.**
- Cookie phiên thành JWT chuẩn HS256 (`header.payload.signature`, base64url), claim `sub` (email), `iat`, `exp`, `iss` = `seo-tool`. Ký và kiểm bằng Web Crypto, dùng được ở `proxy.ts` và route handler. Hạn 7 ngày như cũ.
- Proxy `/api/be/*` gửi thêm `Authorization: Bearer <jwt ngắn hạn>` (5 phút) ký bằng `AUTH_SECRET`, bên cạnh API key.
- BE: khi `AUTH_ENABLED=true` ở BE, guard bắt buộc JWT hợp lệ và lấy người dùng từ `sub` thay vì `x-user-email`. Khi tắt, giữ hành vi cũ. Thêm `AUTH_ENABLED`, `AUTH_SECRET` vào `.env.example` của BE.
- **SSO** **[tự quyết]**: một interface nhà cung cấp danh tính (`password` là bản duy nhất đang chạy) và route `/api/auth/sso/[provider]` trả 501 "Chưa bật SSO". Chưa chọn Google hay Microsoft.
- Người dùng vẫn để trong env **[tự quyết]**, chưa có bảng người dùng.

**Test.** Ký rồi kiểm JWT đúng; từ chối chữ ký sai, hết hạn, sai `iss`, sai thuật toán (`alg: none`); guard BE nhận/từ chối đúng khi bật và tắt; route SSO trả 501.

## Ngoài phạm vi

Đăng nhập bằng Google/Microsoft thật, bảng người dùng, phân quyền, chạy nhiều lượt cùng lúc, chia lô bước nhóm trước, chạy thật tốn tiền để đo.
