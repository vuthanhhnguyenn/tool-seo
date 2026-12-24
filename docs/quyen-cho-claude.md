# Cấp quyền cho Claude khi thêm chức năng mới

Trợ lý riêng (Claude đăng nhập bằng `claude setup-token`) chỉ làm được những chức năng đã khai trong một file:

`apps/api/src/plugins/claude-cli/tools/actions.ts`

Khai xong thì chức năng tự hiện ở bảng quyền (`/my-assistant?muc=quyen`) và Claude tự biết cách gọi. Không phải sửa giao diện hay prompt. Quên khai thì `tools/actions.spec.ts` báo lỗi và liệt kê route còn thiếu, kể cả route của Writer.

## Các bước

1. Viết API như bình thường: schema trong `packages/shared`, route có kiểm dữ liệu vào.
2. Chọn mức quyền theo bảng dưới.
3. Thêm một mục vào đúng nhóm trong `ACTION_GROUPS`. Mảng chức năng hoàn toàn mới thì thêm một nhóm.
4. Route không nên cho Claude dùng thì thêm vào `NOT_OFFERED`, ghi lý do.
5. Chạy `cd apps/api && npx jest src/plugins/claude-cli`.
6. Cách làm việc có nhiều bước thì thêm vào skill `hupuna-seo-tool-operator`, file `references/workflows.md`.
7. Thêm trang mới trên web thì thêm một dòng vào bảng trong `apps/api/prompts/claude-cli/project.md`, để Claude đưa link và chỉ đường đúng. Quên thì `project-map.spec.ts` báo lỗi.
8. Sau khi deploy, nhờ Claude làm thử một lần. Chủ tài khoản đã chọn một mức (ví dụ Toàn quyền) thì chức năng mới tự theo mức đó, nên chọn mức quyền đúng là việc quan trọng nhất. Chưa chọn mức nào thì chỉ quyền xem tự bật.

## Chọn mức quyền

Hỏi lần lượt, dừng ở câu đầu tiên trả lời "có":

| Câu hỏi | `risk` | Khi mới thêm |
|---|---|---|
| Xóa, duyệt, đưa ra ngoài tool, hoặc không lấy lại được? | `danger` | Tắt. Bật rồi Claude vẫn phải hỏi lại trước khi làm |
| Gọi AI hay dịch vụ tính tiền? | `paid` | Tắt |
| Đổi dữ liệu trong tool? | `write` | Tắt |
| Chỉ đọc? | `read` | Bật |

Phân vân giữa hai mức thì chọn mức nặng hơn. Chọn nhẹ quá thì Claude có thể tiêu tiền hoặc xóa mà không ai kịp cản.

## Ví dụ

Vừa thêm chức năng theo dõi thứ hạng, gồm ba route:

```ts
{
  id: 'rankings',
  title: 'Theo dõi thứ hạng',
  actions: [
    {
      id: 'rankings_list',
      title: 'Xem thứ hạng các từ khóa',
      risk: 'read',
      route: ['GET', '/rankings'],
      query: { ...page, q: search },
    },
    {
      id: 'rankings_check',
      title: 'Kiểm tra lại thứ hạng',
      risk: 'paid',
      hint: waitsForJob,
      route: ['POST', '/rankings/check'],
      body: RankingCheckSchema,
    },
    {
      id: 'rankings_delete',
      title: 'Xóa một từ khóa khỏi danh sách theo dõi',
      risk: 'danger',
      route: ['DELETE', '/rankings/{id}'],
    },
  ],
},
```

## Từng trường

| Trường | Cách viết |
|---|---|
| `id` | Chữ thường và gạch dưới, `nhóm_việc`. Không đổi sau khi đã deploy, vì lựa chọn quyền lưu theo tên này |
| `title` | Câu ngắn bắt đầu bằng động từ. Người dùng đọc ở bảng quyền, Claude đọc để biết khi nào dùng |
| `hint` | Điều Claude không tự đoán được: chạy nền, cần gọi gì trước, giới hạn. Không có thì bỏ |
| `route` | `{id}` là số, `{slug:text}` là chữ |
| `query`, `body` | Dùng lại schema trong `packages/shared`, không chép lại |
| `fixedBody` | Dữ liệu luôn gửi kèm mà Claude không được đổi |
| `input` | Cho việc không có route riêng. Phải viết thêm phần xử lý trong `tool-runner.ts` |

## Để Claude làm mượt

- **Danh sách có phân trang và ô tìm.** Kết quả quá dài sẽ bị cắt, Claude phải lọc hẹp lại.
- **Lỗi nói được cách sửa.** Claude đọc nguyên văn `message` để quyết định bước tiếp theo. "Chưa có nhóm sản phẩm, đồng bộ website trước" dùng được, "Bad request" thì không.
- **Việc lâu thì chạy nền** và trả về số hiệu để xem tiến độ.
- **Trả về bản ghi vừa đổi**, để Claude kiểm lại mà không phải gọi thêm.
- **Gọi lại lần hai không gây hại.** Việc tốn phí nên từ chối khi lượt cũ còn chạy.

## Không cấp cho Claude

- Khóa API, mật khẩu, trang Quản trị AI.
- API của chính Trợ lý riêng, nếu không Claude tự bật quyền cho mình được.
- Route chỉ để nhờ AI khác làm việc Claude tự làm được.
- Route nhận file người dùng chọn trên máy.

## Kiểm trước khi xong

- [ ] `npx jest src/plugins/claude-cli` qua.
- [ ] Mức quyền chọn theo bảng, không chọn nhẹ hơn cho tiện.
- [ ] Đọc `title` lên, người không biết code vẫn hiểu.
- [ ] Đã nhờ Claude làm thử khi quyền bật và khi quyền tắt.
- [ ] Skill liên quan đã cập nhật ở cả `tool-seo` và `hupuna-skill`.
