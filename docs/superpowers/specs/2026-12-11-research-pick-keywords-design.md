# Chọn từ trong nghiên cứu từ khóa rồi đi tiếp: đối thủ hoặc viết bài

Ngày: 2026-12-11. Trạng thái: bản nháp, chờ duyệt.

## Mục đích

Sau khi chạy nghiên cứu từ khóa, người dùng (team marketing) tick các từ mình muốn, rồi chọn một trong hai đường:

1. **Nghiên cứu đối thủ** với các từ đó, xong mới viết.
2. **Viết bài luôn**, bỏ qua đối thủ.

Hiện tại không làm được: thanh "Đã chọn N" chỉ có Giữ / Loại / Chuyển cụm / Đặt làm từ chính; nút "Nghiên cứu đối thủ" chỉ có cho cả cụm hoặc một từ; không có đường từ nghiên cứu sang viết bài (bài chỉ tạo được bằng form "Bài mới" gõ tay hoặc từ trang đối thủ).

## Mục tiêu

- Tick từ ở nhiều cụm khác nhau mà không mất lựa chọn khi chuyển cụm.
- Từ các từ đã tick, tạo **một bài**: một từ chính, còn lại là từ phụ.
- Hai nút đi tiếp: "Nghiên cứu đối thủ" và "Viết bài luôn".
- Cảnh báo nhẹ khi lựa chọn dễ sinh bài lẫn ý hoặc trùng việc đã làm.

## Không làm

- Mỗi từ thành một bài riêng (tạo hàng loạt).
- Keyword map, chấm ưu tiên (bước 5–6), lượt tìm thật: việc riêng.
- Sửa form "Bài mới" ngoài việc nhận dữ liệu điền sẵn.

## Thất bại dù vẫn chạy được

- Tạo bài hoặc lượt đối thủ mà người dùng chưa xem lại từ chính/từ phụ.
- Tạo lượt đối thủ trùng (tốn điểm SERP) khi đã có lượt cho cùng từ chính.

## Cách làm đã cân nhắc

| Cách | Mô tả | Được | Mất |
|---|---|---|---|
| A. Giỏ từ + hộp xác nhận (đề xuất) | Lựa chọn giữ qua mọi cụm; thanh dưới có giỏ, bấm nút đi tiếp thì mở hộp xác nhận chọn từ chính, gỡ từ phụ | Đúng luồng người dùng tả; ít đụng BE | Thêm một component hộp xác nhận |
| B. Chỉ thêm 2 nút vào thanh hiện có | Tick trong một cụm, bấm là đi luôn, từ chính = từ đầu tiên | Nhanh nhất | Không chọn được qua nhiều cụm; từ chính bị chọn ngầm |
| C. Trang "Giỏ từ" riêng | Một trang tập hợp từ đã chọn từ nhiều lượt nghiên cứu | Linh hoạt nhất | Lớn, cần lưu giỏ ở BE; vượt nhu cầu hiện tại |

Đề xuất A. Người dùng chưa chốt; chờ duyệt.

## Thiết kế (theo cách A)

### Giỏ từ đã chọn

- Lựa chọn (`picked`) không bị xoá khi chuyển cụm, địa điểm hay bộ lọc. Chỉ xoá khi bấm "Bỏ chọn" hoặc sau khi đi tiếp thành công.
- Thanh dưới hiện "Đã chọn N" kể cả khi các từ đó không nằm trong danh sách đang xem.
- Các nút sửa dữ liệu (Giữ, Loại, Chuyển cụm, Đặt làm từ chính) vẫn chỉ tác động lên từ đang hiện, như hiện tại, để bộ lọc không giấu mất một phần thao tác hàng loạt.

### Thanh dưới

- Trái: Giữ, Loại, Chuyển sang cụm…, Đặt làm từ chính, Bỏ chọn.
- Phải, nổi hơn: "Nghiên cứu đối thủ" và "Viết bài luôn". Chỉ bật khi lượt chạy đã xong và có ít nhất một từ.
- Từ đã bị loại (status drop) không được đưa vào bài; nếu có trong lựa chọn thì hộp xác nhận báo và bỏ ra.

### Hộp xác nhận (dùng chung cho hai nút)

- Từ chính mặc định: từ chính của cụm nếu nó nằm trong lựa chọn; nếu không, từ có lượt tìm cao nhất; nếu không có lượt tìm, từ được tick đầu tiên. Đổi được bằng một nút chọn trên mỗi dòng.
- Danh sách từ phụ, gỡ được từng từ. Giới hạn theo `ArticleCreateSchema`: tối đa 30 từ phụ.
- Cảnh báo (không chặn):
  - Các từ thuộc nhiều cụm hoặc nhiều intent khác nhau.
  - Đã có lượt đối thủ cho từ chính này (dùng `keywordRunId`), kèm link mở lượt đó thay vì tạo mới.
- Nút xác nhận đổi chữ theo đường: "Tạo nghiên cứu đối thủ" hoặc "Sang form viết bài".

### Đường 1: Nghiên cứu đối thủ

- Tạo lượt đối thủ trực tiếp như `startFromKeyword`, thêm từ phụ.
- BE: `CreateDirectCompetitorRunSchema` thêm `secondaryKeywords: string[]` (tùy chọn, mặc định rỗng, tối đa 30); lượt tạo ra lưu vào `secondaryKeywords` sẵn có của `CompetitorRun`, để nút gửi sang viết bài ở trang đối thủ mang theo.
- Sau khi tạo: chuyển sang `/competitors?run=…&job=…` như hiện tại.

### Đường 2: Viết bài luôn

- Mở trang `/writing` với form "Bài mới" đã điền sẵn từ chính, từ phụ, nhóm sản phẩm của lượt nghiên cứu, intent của cụm (nếu tất cả cùng một intent). Người dùng điền nốt các ô còn lại rồi tự bấm tạo.
- Cách truyền dữ liệu: query string trên URL (`/writing?focus=…&secondary=…&group=…&intent=…`). Từ khóa không phải dữ liệu cá nhân.

## Ràng buộc

- Monorepo: `apps/web` (Next.js), `apps/api` (Nest), `packages/shared` (zod schema).
- Không thêm thư viện.
- Tablet 768px trở lên dùng được: thanh dưới xuống dòng, hộp xác nhận cuộn được.
- Test cho logic thuần: chọn từ chính mặc định, gom cảnh báo, dựng/đọc query string.

## Để người làm tự quyết

- Kiểu hộp xác nhận (dialog hay panel bên) theo các panel sẵn có trong `research/[id]/_components`.
- Tên file, cấu trúc component.
- Câu chữ cảnh báo.
