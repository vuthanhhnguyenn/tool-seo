# Module ảnh của Writer

Module này tạo gợi ý ảnh cho bài viết, tạo ảnh từ mô tả hoặc chỉnh ảnh dựa trên ảnh sản phẩm thật. Nó chạy trong dịch vụ Writer, dùng chung MongoDB với bài viết và lưu file ảnh tại `apps/writer/data/generated-images/<article_id>/` trên máy chạy Writer. Bản ghi bài viết chỉ lưu thông tin ảnh và ID file, không lưu base64.

## Cấu hình

Tạo `apps/writer/writer/images/.env` từ [`.env.example`](.env.example). Chỉ đặt key thật trong `.env`; file này không được commit. Writer đọc cấu hình khi khởi động, nên sau mỗi lần sửa `.env` cần khởi động lại Writer (`npm run writer` từ thư mục gốc nếu đang chạy riêng dịch vụ này).

Hai biến chọn hai luồng khác nhau:

| Biến | Dùng cho | Giá trị hỗ trợ |
| --- | --- | --- |
| `TEXT_IMAGE_PROVIDER` | Tạo ảnh từ mô tả của từng gợi ý trong tab **Duyệt và xuất** | `muse`, `muse_worker`, `muse2api`, `hhtech`, `opencode` |
| `IMAGE_PROVIDER` | Chỉnh ảnh dựa trên URL ảnh sản phẩm Hupuna qua API Writer | `muse`, `muse_worker`, `muse2api`, `gemini`, `muapi`, `openai` |

**Không điền URL vào `TEXT_IMAGE_PROVIDER`.** Biến này nhận tên provider. URL của HH Tech đặt ở `HHTECH_IMAGE_BASE_URL`; URL gateway Muse đặt ở `MUSE2API_BASE_URL`.

### Muse miễn phí trên máy cá nhân (`muse_worker`)

```env
TEXT_IMAGE_PROVIDER=muse_worker
IMAGE_PROVIDER=muse_worker
MUSE_WORKER_KEY=<chuỗi ngẫu nhiên>
```

Writer để việc vào MongoDB, máy chạy muse2api tự hỏi việc, vẽ rồi gửi ảnh về ([scripts/muse-worker](../../../../scripts/muse-worker/README.md)). Không mở cổng hay đường hầm nào vào máy đó. **Không đưa cổng 18610 của muse2api ra internet:** bản 71ecaef nhận mọi khóa bắt đầu bằng `LLM_`, nên ai biết địa chỉ cũng dùng được tài khoản Muse.

### Muse qua OpenRouter (trả phí, không cần máy bật sẵn)

```env
TEXT_IMAGE_PROVIDER=muse
IMAGE_PROVIDER=muse
```

Gọi model `meta/muse-image` của Meta qua OpenRouter, không cần gateway hay máy cá nhân bật sẵn. Khóa lấy từ nhà cung cấp OpenRouter đang bật ở trang Cài đặt AI; muốn dùng khóa riêng thì đặt `OPENROUTER_API_KEY`. Tài khoản OpenRouter cần có tiền (khoảng 0,01 USD một ảnh, xem 2026-12-26).

Ảnh AI và ảnh tải lên được lưu thêm một bản WebP trong MongoDB (`writer_image_files`), vì ổ đĩa của Render bị xóa mỗi lần deploy.

### Chỉ tạo ảnh bằng Muse qua muse2api

Chạy gateway muse2api và đăng nhập tài khoản Muse trong gateway trước. Writer cần truy cập được gateway trong suốt quá trình tạo ảnh. Nếu cả hai chạy trên cùng máy, cấu hình:

```env
TEXT_IMAGE_PROVIDER=muse2api
MUSE2API_BASE_URL=http://127.0.0.1:18610/v1
MUSE2API_API_KEY=<api-key-cua-gateway-muse2api>
```

`MUSE2API_API_KEY` là **API key dùng để gọi gateway**, không phải admin key dùng để quản trị tài khoản trong extension. Với thiết lập muse2api hiện tại, có thể lấy API key từ `D:\muse2api\data\api_key`. Nếu Writer ở máy khác, thay `127.0.0.1` bằng địa chỉ gateway mà máy Writer truy cập được. Base URL phải có `/v1` và không thêm `/images/generations`.

Khi `TEXT_IMAGE_PROVIDER=muse2api`, mỗi gợi ý tạo một request `POST /v1/images/generations` với `prompt` là mô tả cảnh và `response_format=b64_json`. Module cũng chấp nhận URL ảnh trong phản hồi, tải ảnh về và kiểm tra định dạng PNG, JPEG hoặc WebP.

### Cấu hình hiện tại: chỉ dùng Muse

Đặt `TEXT_IMAGE_PROVIDER=muse2api` để mọi ảnh tạo từ prompt đi qua Muse, không chọn ngẫu nhiên HH Tech. Luồng chỉnh ảnh cũng đang dùng `IMAGE_PROVIDER=muse2api`. Cần gateway Muse chạy tại `MUSE2API_BASE_URL` và `MUSE2API_API_KEY` hợp lệ.

Mọi ảnh do AI tạo hoặc chỉnh sửa (trong luồng bài viết và thư viện ảnh độc lập) đều được đóng logo từ `assets/hupuna-logo-800.png` ở góc trên bên phải. Ảnh tải lên hoặc ảnh tham khảo không bị thay đổi.

### Chỉnh ảnh sản phẩm thật bằng Muse

Luồng này độc lập với `TEXT_IMAGE_PROVIDER`. Nếu dùng API chỉnh ảnh tham chiếu, đặt thêm:

```env
IMAGE_PROVIDER=muse2api
MUSE2API_BASE_URL=http://127.0.0.1:18610/v1
MUSE2API_API_KEY=<api-key-cua-gateway-muse2api>
```

Endpoint `POST /writing/articles/{article_id}/images/{index}/generate` nhận `referenceUrl` là URL HTTPS trên `hupuna.com` hoặc `www.hupuna.com` trỏ tới ảnh PNG/JPEG dưới 5 MB. Writer tải ảnh tham chiếu rồi gọi `POST /v1/images/edits` của muse2api. Đây là luồng API riêng; nút **Gợi ý ảnh cần chụp** trên giao diện hiện dùng luồng tạo ảnh từ chữ.

## Sử dụng trên giao diện

1. Hoàn thành các bước **Dàn ý → Viết → Kiểm tra**, rồi mở **Duyệt và xuất**.
2. Bấm **Gợi ý ảnh cần chụp**. Writer tạo các mô tả cảnh và xếp job tạo một ảnh cho mỗi gợi ý. Không cần duyệt bài trước khi tạo ảnh.
3. Chờ ảnh xuất hiện. Hover ảnh để đọc alt; bấm ảnh để xem lớn. Ở cửa sổ xem lớn, bấm **Bỏ chọn ảnh** nếu không dùng. Bấm **Hoàn tác** trong khung đã bỏ chọn để khôi phục đúng ảnh cũ.
4. Ảnh bỏ chọn không nằm trong danh sách ảnh của gói xuất. Ảnh chưa được tự chèn vào HTML bài viết hoặc tải lên WordPress.

Nếu tạo ảnh lỗi, khung gợi ý có nút **Tạo ảnh AI** để thử lại riêng ảnh đó. Bấm **Gợi ý lại** sẽ tạo lại danh sách gợi ý và các job ảnh tương ứng.

## Kiểm tra và xử lý lỗi

- `MUSE2API_NOT_CONFIGURED` hoặc `IMAGE_KEYS_MISSING`: kiểm tra `MUSE2API_API_KEY` trong `images/.env`; chế độ ngẫu nhiên còn cần `HHTECH_IMAGE_API_KEY`.
- `MUSE2API_UPSTREAM_ERROR`: xem HTTP status Muse trả về; 401/403 thường liên quan key hoặc quyền, 429/503 là giới hạn hoặc dịch vụ tạm thời không sẵn sàng.
- `MUSE2API_TIMEOUT`, `MUSE2API_CONNECTION_FAILED` hoặc `MUSE2API_RESPONSE_INVALID`: kiểm tra gateway, tài khoản Muse và `MUSE2API_BASE_URL`.
- `HHTECH_ACCESS_DENIED`, `HHTECH_QUOTA` hoặc `HHTECH_UPSTREAM_ERROR`: kiểm tra key, quyền dùng model, credit và phản hồi HTTP từ HH Tech.
- Ảnh có ID nhưng không mở được: ảnh tạo trước 2026-12-26 chỉ nằm trên ổ đĩa của máy Writer, cần tạo lại. Ảnh mới có bản sao trong MongoDB.

Không dán API key hoặc cookie tài khoản vào log, ảnh chụp màn hình hay commit Git.

## Thư viện ảnh độc lập

Trang này nhận chủ đề hoặc từ khóa, sau đó dùng một lượt gọi LLM để tạo brief ngắn và 3–6 cảnh ảnh. Mỗi cảnh có nút riêng để tạo ảnh; image provider chỉ được gọi khi bấm nút tạo ảnh. Brief không được lấy tự động từ bài Writer.

Ảnh PNG/JPEG trong thư viện có thể chỉnh bằng prompt riêng. Kết quả được lưu thành ảnh mới để giữ nguyên ảnh gốc; tính năng dùng provider `IMAGE_PROVIDER` và các cấu hình chỉnh ảnh tương ứng.
