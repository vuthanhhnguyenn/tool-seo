# Plugin "Trợ lý riêng"

Trang `/my-assistant` để chủ tài khoản Claude hỏi, phân tích và viết bài SEO bằng Claude Code cài trên máy chạy API. Dùng gói thuê bao Claude, không dùng API key.

## Cài đặt

Làm trên **máy đang chạy API**, bằng đúng người dùng hệ thống chạy API:

1. `npm install -g @anthropic-ai/claude-code`
2. `claude auth login`, rồi đăng nhập trong trình duyệt.
3. Trong `apps/api/.env`: đặt `CLAUDE_CLI_PASSWORD` (từ 12 ký tự), khởi động lại API.
4. Mở `/my-assistant`, nhập mật khẩu đó, gạt công tắc bật.

Lệnh `claude` không nằm trong PATH thì điền đường dẫn đầy đủ vào `CLAUDE_CLI_PATH`.

## Máy nào chạy được

| Nơi chạy API | Được không |
|---|---|
| Máy cá nhân, VPS | Được. File đăng nhập nằm trong thư mục người dùng, khởi động lại vẫn còn |
| Render có ổ đĩa (gói trả phí) | Được. Đặt `CLAUDE_CONFIG_DIR` trỏ vào ổ đĩa, đăng nhập một lần qua Shell |
| Render miễn phí | Không. Không có ổ đĩa nên mất đăng nhập mỗi lần khởi động lại |
| Vercel | Không. Chỉ chạy phần web; phần web trên Vercel vẫn dùng được khi `BE_URL` trỏ tới máy có plugin |

## Giới hạn theo điều khoản của Anthropic

Nguồn: https://code.claude.com/docs/en/legal-and-compliance và https://code.claude.com/docs/en/authentication (đọc ngày 23/12/2026).

- Gói thuê bao dành cho chính người mua dùng. Không đưa mật khẩu trang này cho người khác, và **không nối plugin vào luồng viết bài chung của team**. Việc chung dùng API key ở trang Quản trị AI.
- Tool không nhận, đọc hay lưu mật khẩu hoặc token Claude. Đăng nhập chỉ qua lệnh `claude auth login`.
- Không dùng tên hay logo Claude làm tên tính năng.

## Cách hoạt động

- `claude-cli.runner.ts` là nơi duy nhất gọi `claude -p`. Câu hỏi đi qua stdin. Claude chỉ có hai công cụ tìm web và đọc trang web, không có lệnh máy hay quyền đọc file.
- `cli-env.ts` chỉ truyền vài biến môi trường cần thiết. `ANTHROPIC_API_KEY` bị chặn vì `claude -p` sẽ dùng key đó thay cho gói thuê bao. Bí mật của API (MongoDB, key AI) cũng không lọt vào.
- Câu trả lời chạy tiếp khi đóng trình duyệt, mở lại trang thì xem tiếp. Tối đa 2 câu cùng lúc, mỗi câu tối đa 15 phút.
- Cuộc trò chuyện lưu trong collection `claude_cli_threads`, công tắc trong `settings`. Ai đọc được database thì đọc được cuộc trò chuyện.
- Bài viết được chấm bằng bộ luật code sẵn có (`core/rules`), không gọi AI judge. Prompt ở `apps/api/prompts/claude-cli/`.

## Gỡ plugin

Tắt công tắc là đủ. Muốn bỏ hẳn: xóa thư mục này, `apps/api/prompts/claude-cli`, `apps/web/src/app/my-assistant`, rồi bỏ `ClaudeCliModule` trong `app.module.ts` và mục "Trợ lý riêng" trong `sidebar.tsx`.
