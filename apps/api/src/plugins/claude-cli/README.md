# Plugin "Trợ lý riêng"

Trang `/my-assistant` để chủ tài khoản Claude hỏi, phân tích và viết bài SEO bằng Claude Code cài trên máy chạy API. Dùng gói thuê bao Claude, không dùng API key.

## Cài đặt

Làm trên **máy đang chạy API**, bằng đúng người dùng hệ thống chạy API:

1. `npm install -g @anthropic-ai/claude-code`
2. Đăng nhập bằng một trong hai cách ở mục dưới.
3. Trong `apps/api/.env`: đặt `CLAUDE_CLI_PASSWORD` (từ 12 ký tự), khởi động lại API.
4. Mở `/my-assistant`, nhập mật khẩu đó, gạt công tắc bật.

Lệnh `claude` không nằm trong PATH thì điền đường dẫn đầy đủ vào `CLAUDE_CLI_PATH`.

## Hai cách đăng nhập

**Cách 1, đăng nhập trên máy:** chạy `claude auth login` rồi đăng nhập trong trình duyệt. Claude Code tự giữ file đăng nhập.

**Cách 2, dùng token:** hợp với máy chủ chỉ vào được qua SSH, hoặc nơi không giữ được file.

1. Chạy `claude setup-token` trên máy chủ, hoặc trên máy cá nhân có trình duyệt. Mở đường dẫn lệnh in ra, đồng ý, dán mã về terminal nếu được hỏi.
2. Chép token vừa in vào `CLAUDE_CODE_OAUTH_TOKEN` trong `apps/api/.env` (hoặc phần Environment của Render), viết liền một dòng.
3. Khởi động lại API.

Cần biết:

- Cần gói Pro, Max, Ultra, Team hoặc Enterprise. Token có hạn một năm, hết hạn thì tạo lại.
- Coi token như mật khẩu: không commit, không gửi qua chat, không dán vào trang web.
- Có token thì Claude Code dùng token, bỏ qua đăng nhập của cách 1. Muốn quay lại cách 1 thì xóa biến này.
- `claude auth status` nhận mọi token, kể cả token sai. Trang chỉ biết token hỏng khi Claude từ chối câu hỏi đầu tiên, lúc đó trang báo và khóa ô hỏi tới khi bấm "Kiểm tra lại".

## Máy nào chạy được

- **Máy cá nhân, VPS từ 4 GB RAM:** được, dùng cách nào cũng được.
- **Render trả phí từ 4 GB RAM** (gói `2c-4g`, tên cũ là Pro): được, dùng token nên không cần ổ đĩa.
- **Render miễn phí, Starter (512 MB), Standard (2 GB):** dưới mức 4 GB RAM mà Claude Code yêu cầu. Token giải quyết được việc mất đăng nhập, không giải quyết được việc thiếu bộ nhớ: hết bộ nhớ thì cả API của team khởi động lại. Ngày 23/12/2026 đã chạy thử trên gói miễn phí: viết từng bài một thì chạy được, API không bị khởi động lại. Chưa thử nhiều câu cùng lúc.
- **Vercel:** không, chỉ chạy phần web.

Web chỉ gọi một API, là địa chỉ trong `BE_URL`. Cài trên cả VPS và Render thì trang dùng máy mà `BE_URL` đang trỏ tới; cuộc trò chuyện vẫn thấy ở cả hai nếu chung database.

### VPS

Ubuntu hoặc Debian. Máy đang chạy nginx thì lệnh thêm một trang riêng tên `zz-tool-seo.conf` vào nginx, các trang khác giữ nguyên; cổng 80, 443 còn trống thì lệnh cài Caddy. Vào VPS qua SSH:

```bash
sudo apt install -y git
sudo git clone https://gitlab.com/nguyenlamptit1/tool-seo.git /opt/tool-seo
sudo bash /opt/tool-seo/scripts/vps/install.sh
```

Thêm tên miền vào cuối lệnh thứ ba nếu có, không thì API dùng `<ip>.sslip.io`. Lần đầu lệnh dừng lại và in việc cần điền: chạy `claude setup-token`, điền `apps/api/.env`, cho phép IP của VPS trong MongoDB Atlas, rồi chạy lại đúng lệnh đó. Muốn cập nhật code mới cũng chạy lại lệnh này. Xong thì đổi `BE_URL` của web sang địa chỉ lệnh vừa in và deploy lại web.

Xem log: `journalctl -u tool-seo-api -f`.

### Render

1. Trên máy cá nhân: `npm install -g @anthropic-ai/claude-code`, rồi `claude setup-token` và chép token.
2. Service của API, Settings, Build Command: thêm vào cuối `&& npm install --prefix .claude-cli @anthropic-ai/claude-code`.
3. Service của API, Environment, thêm ba biến:
   - `CLAUDE_CLI_PASSWORD`: mật khẩu từ 12 ký tự.
   - `CLAUDE_CODE_OAUTH_TOKEN`: token ở bước 1.
   - `CLAUDE_CLI_PATH`: `/opt/render/project/src/.claude-cli/node_modules/.bin/claude`
4. Lưu và deploy lại. Ai vào được trang Environment của Render thì đọc được token.

Render khởi động lại thì cuộc trò chuyện vẫn tiếp được, vì lịch sử nằm trong MongoDB.

## Giới hạn theo điều khoản của Anthropic

Nguồn: https://code.claude.com/docs/en/legal-and-compliance và https://code.claude.com/docs/en/authentication (đọc ngày 23/12/2026).

- Gói thuê bao dành cho chính người mua dùng. Không đưa mật khẩu trang này cho người khác, và **không nối plugin vào luồng viết bài chung của team**. Các model "Claude của bạn" ở ô AI chỉ chạy khi tab đó đã nhập mật khẩu này; người khác trong team vẫn dùng AI của hệ thống. Việc chung dùng API key ở trang Quản trị AI.
- Đăng nhập chỉ qua lệnh gốc của Claude Code. Trang web không có ô nhập mật khẩu hay token Claude; token nằm trong cấu hình máy chủ do chính chủ tài khoản đặt, tool chỉ chuyển cho Claude Code và không ghi vào database hay log.
- Không dùng tên hay logo Claude làm tên tính năng.

## Nối với các luồng SEO

- **Từ khóa, đối thủ:** chọn một lượt nghiên cứu đã xong trong ô "Dữ liệu trong tool", hoặc bấm "Phân tích bằng Trợ lý riêng" ở trang của lượt đó. `research-source.ts` chỉ đọc dữ liệu đã lưu, không chạy lại nghiên cứu và không sửa gì.
- **Viết bài:** chọn lượt nghiên cứu và chủ đề, Claude viết theo dữ liệu đó. Nút "Lưu vào Bài viết" (hoặc nhờ Claude lưu khi đã bật quyền) tạo bài nháp qua `POST /writing/articles/import` của Writer; từ đó sửa, kiểm tra và duyệt như bài khác. Link nội bộ không có trong catalog bị bỏ.
- **Sửa bài trong trang Bài viết:** bôi đen một đoạn hoặc nhắn ở khung Trợ lý AI, chọn Claude ở ô AI. Claude đưa đề xuất, bấm Nhận thì mới thay vào bài. Trình duyệt gửi `x-claude-model` và `x-admin-password`, Writer dựng câu lệnh rồi gọi lại `POST /claude-cli/complete`, tối đa 2 lượt cùng lúc. `system` là phần giống nhau giữa các lần gọi: Claude đọc lại phần này với giá rất thấp.
- **Link ngoài và ảnh:** chỉ giữ link ngoài có trong `packages/shared/src/external-links.ts` (Writer đọc bản `external-links.json`, test giữ hai bản giống nhau). Dòng `![alt](anh: cảnh)` thành gợi ý ảnh của bài.
- **Viết từ trang "Viết bài mới":** chọn một model Claude ở ô Model AI. Claude nhận đủ lựa chọn trong biểu mẫu, tài liệu sản phẩm, skill viết bài và các cụm từ cấm đang dùng ở "Quản lý Rule". Viết xong nó tự sửa một lượt theo bộ luật, chỉ giữ bản sửa khi ít lỗi hơn, rồi tự lưu vào Bài viết.
- **Lựa chọn sẵn:** ô chọn AI ở Viết bài, Nghiên cứu từ khóa và Nghiên cứu đối thủ để sẵn Claude Opus 5.5 (`DEFAULT_CLAUDE_MODEL` ở `packages/shared`; danh sách model và bản ghim ở `CLAUDE_MODELS` cùng file; Opus 5.6 và Sonnet 5.6 cần Claude Code 2.1.354 trở lên). Bước AI đầu tiên trong tab sẽ hỏi mật khẩu trang này; ai không có mật khẩu bấm "Dùng AI chung", trình duyệt nhớ lựa chọn đó. Tool không tự đổi sang AI chung khi Claude lỗi.
- **Nghiên cứu từ khóa, đối thủ:** `owner-analysis.ts` kiểm mật khẩu ngay ở request, tác vụ nền chỉ giữ tên model, không giữ mật khẩu. Riêng bước "Đánh giá bằng nhiều AI" dùng danh sách model của nó.
- Viết theo lô, tạo ảnh và Quản lý Rule vẫn dùng khóa API ở trang Quản trị AI. Mọi lượt gọi Claude ở đây đều do chủ tài khoản tự bấm sau khi nhập mật khẩu.

## Quyền

Trang `/my-assistant?muc=quyen` liệt kê mọi chức năng Claude dùng được trong tool, bật từng quyền, cả nhóm hoặc tất cả. Khai trong `tools/actions.ts`, lựa chọn lưu trong `settings` (`claude-cli-permissions`). Chọn một mức (Chỉ xem, Làm việc hằng ngày, Toàn quyền) thì chức năng thêm sau này cũng theo mức đó.

| Mức | Mặc định | Ý nghĩa |
|---|---|---|
| Xem | Bật | Chỉ đọc |
| Tạo và sửa | Tắt | Đổi dữ liệu trong tool, sửa lại được |
| Tốn phí | Tắt | Gọi AI hoặc nguồn tra cứu tính tiền theo khóa API chung |
| Không hoàn tác | Tắt | Xóa, duyệt, đưa lên website. Lần gọi đầu máy chủ chỉ trả lời "chưa làm"; gọi lại đúng dữ liệu đó ở câu hỏi sau mới chạy |

- Quyền kiểm ở máy chủ: Claude không thấy chức năng đang tắt, gọi thẳng cũng bị từ chối.
- Chức năng cố ý không đưa cho Claude (khóa API ở Quản trị AI, tự cấp quyền cho mình, tải file lên...) nằm trong `NOT_OFFERED` kèm lý do. Thêm route mới mà quên khai thì `tools/actions.spec.ts` báo lỗi. Hướng dẫn từng bước: `docs/quyen-cho-claude.md`.

## Skill

Trang `/my-assistant?muc=skill` để đọc, sửa, thêm, tắt skill và tài liệu đi kèm. Skill có sẵn nằm ở `apps/api/prompts/claude-cli/skills`; phần chủ tài khoản sửa lưu trong `claude_cli_skills` và thắng bản có sẵn. Claude chỉ thấy tên và mô tả, tới khi cần mới mở nội dung. Bản giống hệt nằm ở kho `hupuna-skill`: sửa một nơi thì cập nhật nơi còn lại.

## Cách hoạt động

- `claude-cli.runner.ts` là nơi duy nhất gọi `claude -p`. Câu hỏi đi qua stdin. Claude có công cụ tìm web, đọc trang web và các chức năng của tool theo quyền, không có lệnh máy hay quyền đọc file.
- `tools/tool-server.ts` mở một cổng MCP chỉ nghe ở 127.0.0.1, mỗi câu hỏi một khóa riêng, hết câu là hỏng. `tools/tool-runner.ts` làm việc bằng cách gọi lại chính API của tool, nên mọi kiểm tra dữ liệu vẫn áp dụng.
- **Ảnh đính kèm:** dán, kéo thả hoặc chọn tối đa 5 ảnh mỗi tin. Trình duyệt thu nhỏ ảnh trước khi gửi (Vercel chặn yêu cầu quá 4,5 MB), `cli-image.ts` nhận dạng loại ảnh rồi đưa cho Claude qua `--input-format stream-json`. Ảnh lưu trong `claude_cli_images`, xóa cuộc trò chuyện thì ảnh cũng bị xóa. Khung chat trong bài viết và dàn ý cũng nhận ảnh khi chọn Claude ở ô AI, nhưng không lưu lại ảnh.
- `cli-env.ts` chỉ truyền vài biến môi trường cần thiết. `ANTHROPIC_API_KEY` bị chặn vì `claude -p` sẽ dùng key đó thay cho gói thuê bao. Bí mật của API (MongoDB, key AI) cũng không lọt vào.
- Câu trả lời chạy tiếp khi đóng trình duyệt, mở lại trang thì xem tiếp. Tối đa 2 câu cùng lúc, mỗi câu tối đa 15 phút.
- Cuộc trò chuyện lưu trong collection `claude_cli_threads`, công tắc trong `settings`. Ai đọc được database thì đọc được cuộc trò chuyện.
- Bài viết được chấm bằng bộ luật code sẵn có (`core/rules`), không gọi AI judge. Prompt ở `apps/api/prompts/claude-cli/`.

## Gỡ plugin

Tắt công tắc là đủ. Muốn bỏ hẳn: xóa thư mục này, `apps/api/prompts/claude-cli`, `apps/web/src/app/my-assistant`, rồi bỏ `ClaudeCliModule` trong `app.module.ts` và mục "Trợ lý riêng" trong `sidebar.tsx`.
