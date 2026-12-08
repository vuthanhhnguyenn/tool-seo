# Nghiên cứu từ khóa không tốn phí tra cứu

Ngày 2026-12-08. Sửa luồng của `2026-12-04-keyword-research-design.md` và `2026-12-05-research-pipeline-design.md`.

## Vì sao

Người dùng muốn luồng nghiên cứu từ khóa chạy một mạch, không còn lượt tra nào tính phí. Hiện có hai chỗ tốn tiền:

- Tra Google qua Geekflare, 2 điểm mỗi từ, kèm màn "duyệt hạn mức". Dùng để phân cụm theo số trang trùng và lấy hạng của hupuna.com.
- DataForSEO (Google Ads): tự gọi lúc thu thập để lấy gợi ý, và gọi khi bấm "Lấy lượt tìm".

Người dùng chốt: AI gom cụm theo nghĩa là đủ, không cần dữ liệu Google thật (trang top, hạng hupuna.com).

## Mục tiêu

- Luồng mới: seed → gợi ý miễn phí (Google, DuckDuckGo, Keyword Tool) và biến thể AI → AI lọc → AI gom cụm (head keyword, ý định, lý do) → xong.
- Không còn lời gọi nào tới Geekflare hay DataForSEO từ module nghiên cứu từ khóa.
- Lượt tìm chỉ lấy từ Keyword Tool (miễn phí) và file CSV Keyword Planner.

## Không làm

- Không đổi bước đọc đối thủ (`modules/competitor-research`): nó vẫn dùng Geekflare qua `SerpService`.
- Không đổi `ClusterHandoffSchema`.
- Không thêm nguồn trả phí khác, không cho AI đoán lượt tìm hay hạng.

## Cách làm đã chọn

Đã cân nhắc:

- **A. Gỡ hẳn phần tính phí khỏi luồng (người dùng chọn).** Ít code, ít nhánh, ít chỗ hỏng. Muốn dùng lại thì lấy từ git.
- **B. Tắt bằng công tắc env.** Giữ được đường quay lại, nhưng phải bảo trì và test hai nhánh luồng mà không ai dùng.

## Chi tiết

### Backend (`apps/api`)

- Lọc xong, bước AI gom cụm hiện có (`GroupService`) là bước phân cụm cuối: `FilterService.filter` chạy lọc, gom cụm, rồi đặt trạng thái `done`, không qua `awaiting_budget`.
- Từ AI chưa chắc (`unsure`, hoặc khác quy cách với head) vẫn ở trong cụm, cờ `doubtful` giữ nguyên để giao diện hiện "AI chưa chắc".
- "Chạy lại phân cụm" (`rerun` với `step: 'cluster'`) chạy lại `GroupService`, vẫn hỏi xác nhận khi có chỉnh sửa sẽ mất.
- Gỡ: `SerpStepService`, `ClusterService` (phân cụm theo trang trùng), `VolumeService` và route `volume/fetch`, các route `quote`, `search`, `reopen`, bước `search` của job, `DataForSeoClient` và `budget.ts`, lời gọi Google Ads trong `CollectService`, `DATAFORSEO_*` trong `.env.example`. `CLAUDE_MODEL_CLUSTER` giữ vì bước lọc và gom cụm vẫn dùng tầng model `cluster`.
- Giữ `GeekflareClient`, `SerpService`, `url.ts` cho bước đối thủ.

### Dữ liệu cũ

- Giữ trong schema các trường và trạng thái cũ (`serpState`, `ownPosition`, `budget`, `awaiting_budget`, `searching`, `clustering`) để các lượt chạy cũ vẫn đọc được.
- Lượt chạy cũ đang ở `awaiting_budget`: giao diện hiện nút "Gom cụm bằng AI", gọi `rerun` với `step: 'cluster'`.

### Giao diện (`apps/web/src/app/research`)

- Bỏ `budget-gate.tsx`, nút "Lấy lượt tìm", mục "Kiểm chứng thêm", câu "có thể tốn điểm tra SERP", cột và nhãn "Hạng Hupuna", dấu "đã tra Google".
- Sắp xếp cụm theo tổng lượt tìm (nếu có) thay cho hạng.
- Xuất CSV bỏ cột hạng.

### Tài liệu

- `CLAUDE.md`: bước 4 thành "AI gom cụm theo nghĩa"; bước 6 bỏ "vị trí hiện tại"; bảng nguồn dữ liệu bỏ SERP API khỏi nghiên cứu từ khóa (bước đối thủ vẫn dùng); dòng "SERP hiện dùng Geekflare" ghi rõ chỉ còn bước đối thủ.

## Quyết định tôi tự chốt (người dùng xem lại)

- AI gom tối đa 300 từ trong một lần gọi (hiện 150). Trước đây từ ngoài giới hạn được tra Google, giờ không còn đường đó. Từ vượt giới hạn để chưa có cụm, ghi chú trong lượt chạy nói rõ số lượng, người dùng tự xếp.
- Head keyword: từ có lượt tìm lớn nhất trong cụm, không có lượt tìm thì theo AI chọn (như hiện tại).
- Test logic phân cụm theo trang trùng (`cluster.ts`, `overlap`) bỏ cùng code; `url.ts` và test của nó giữ vì bước đối thủ dùng.

## Để builder tự quyết

- Thứ tự gỡ và cách tách commit.
- Câu chữ ghi chú và nhãn trạng thái, theo giọng hiện có.
