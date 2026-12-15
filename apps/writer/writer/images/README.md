# Module ảnh

Module này xử lý gợi ý ảnh và lưu lựa chọn ảnh cho một bài viết. Nó dùng chung tiến trình FastAPI, MongoDB và cơ chế khóa bài của `apps/writer`.

- `routes.py`: API `POST` và `PUT /writing/articles/{article_id}/images`.
- `service.py`: tạo gợi ý từ nội dung bài, kiểm tra và lưu lựa chọn.
- `writer/models.py` giữ hợp đồng `ImageIdea` dùng chung với chi tiết bài và bản xuất.

## Thử tạo ảnh bằng Gemini

`gemini.py` gọi Gemini để chỉnh một ảnh sản phẩm thật lấy từ URL HTTPS trên `hupuna.com`. Cấu hình `GEMINI_API_KEY` trong `apps/writer/writer/images/.env`; model mặc định là `gemini-2.5-flash-image`. Ảnh thử lưu trong `apps/writer/data/generated-images/` trên máy chạy writer và được xem qua API có xác thực. Đây là file local phục vụ bản thử, chưa phải nơi lưu bền vững cho nhiều máy. Không lưu dữ liệu ảnh base64 trong bản ghi bài viết.

Luồng hiện tại: gợi ý ảnh bằng chữ → nhập URL ảnh sản phẩm thật → tạo một ảnh thử → xem và đối chiếu trong web. Gemini có thể thay đổi chi tiết sản phẩm hoặc logo dù prompt yêu cầu giữ nguyên; người dùng phải duyệt bằng mắt. Ảnh thử chưa được chèn vào HTML xuất hoặc tải lên WordPress.

## Tạo ảnh qua MuAPI

Đặt `IMAGE_PROVIDER=muapi`, `MUAPI_API_KEY` và `MUAPI_IMAGE_MODEL=seedream-5.0-flash-edit` trong `apps/writer/writer/images/.env`, sau đó khởi động lại writer. Key được tạo trong Dashboard MuAPI → API Keys. API tạo ảnh tính credit; có thể dùng sandbox key để kiểm tra luồng nhưng sandbox trả ảnh giả. Model Seedream edit có giá niêm yết khoảng $0.027/lượt tại thời điểm tích hợp; hãy kiểm tra giá trong Dashboard trước khi tạo.

Provider tải ảnh tham chiếu lên MuAPI, gọi endpoint Seedream edit bất đồng bộ, chờ kết quả rồi lưu ảnh về thư mục local như provider Gemini. MuAPI yêu cầu tài khoản có số dư credit lớn hơn 0 kể cả để upload file. Ảnh tham chiếu được gửi cho dịch vụ bên thứ ba; chỉ dùng ảnh sản phẩm phù hợp để chia sẻ.

## Tạo ảnh qua OpenAI API

Đặt `IMAGE_PROVIDER=openai`, `OPENAI_API_KEY` và tùy chọn `OPENAI_IMAGE_MODEL=gpt-image-2.5-sunburst` trong `apps/writer/writer/images/.env`, sau đó khởi động lại writer. Provider dùng endpoint Images Edits để gửi ảnh sản phẩm tham chiếu và tải kết quả về cùng luồng xem trước. OpenAI API tính phí riêng với ChatGPT; tùy tài khoản có thể cần xác minh Organization trước khi dùng GPT Image. Kiểm tra hạn mức và chi phí ở Platform trước khi tạo.

## Tạo ảnh qua muse2api

Chạy muse2api trên cùng máy với writer và đặt `MUSE2API_DRIVER=browser` trong `D:\muse2api\.env`. Trong `apps/writer/writer/images/.env`, đặt `TEXT_IMAGE_PROVIDER=muse2api` cho ảnh tạo từ mô tả và `IMAGE_PROVIDER=muse2api` cho ảnh chỉnh từ ảnh sản phẩm. Đặt `MUSE2API_BASE_URL=http://127.0.0.1:18610/v1` và `MUSE2API_API_KEY` bằng key của gateway (`D:\muse2api\data\api_key`). Khởi động lại writer sau khi đổi cấu hình. Ở tab Duyệt và xuất, nút Gợi ý ảnh cần chụp lưu các cảnh và tự xếp job tạo ảnh cho từng cảnh; ảnh hoàn tất thay ô alt bên trái. Không cần duyệt bài trước khi tạo ảnh. Ảnh kết quả vẫn được lưu ở `apps/writer/data/generated-images/`; muse2api cần chạy trong suốt lúc tạo ảnh. Nếu writer chạy trên máy khác, dùng URL mà máy đó truy cập được thay cho `127.0.0.1`.

## Tạo ảnh qua HH Tech

Đặt `TEXT_IMAGE_PROVIDER=hhtech`, `HHTECH_IMAGE_API_KEY`, `HHTECH_IMAGE_BASE_URL=https://hhtechapi.com/v1` và `HHTECH_IMAGE_MODEL` trong `apps/writer/writer/images/.env`, rồi khởi động lại writer. Một key dùng chung cho các model đã thử: `gpt-image-2`, `grok-imagine-image`, `gemini-3.1-flash-image`. Mỗi lần tạo ảnh dùng model đang đặt trong `.env`; chọn model khác bằng cách đổi biến và khởi động lại writer. Luồng này chỉ tạo ảnh từ mô tả chữ. Các yêu cầu tạo ảnh thành công có thể trừ credit của HH Tech.

## Cấu hình riêng của module ảnh

Module ảnh dùng `apps/writer/writer/images/.env` cho key, provider, model và base URL của các dịch vụ tạo ảnh. File này được Git bỏ qua; xem `.env.example` cùng thư mục. Các biến ảnh trong `apps/writer/.env` không còn được đọc. Writer vẫn dùng chung tiến trình, database và key nội bộ với module ảnh.

Luồng tạo ảnh từ mô tả chữ sau khi duyệt dùng `OPENCODE_IMAGE_API_KEY`, `OPENCODE_IMAGE_BASE_URL` và `OPENCODE_IMAGE_MODEL`. Thay đổi `.env` cần khởi động lại writer.
