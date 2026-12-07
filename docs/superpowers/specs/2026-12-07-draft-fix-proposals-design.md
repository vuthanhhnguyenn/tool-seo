# Viết xong không phải chờ chấm: đề xuất sửa cho người dùng duyệt

Ngày 2026-12-07. Thay đổi nhỏ, nằm trong `apps/writer` và màn viết bài của `apps/web`.

## Vì sao

Lượt viết lúc 09:39 ngày 2026-12-07 viết 7 mục và FAQ mất khoảng 50 giây. Sau đó bài bị khóa thêm khoảng 3 phút để chấm và tự sửa:

- AI chấm (judge) đọc cả bài, khoảng 36 nghìn ký tự, mất 20 đến 50 giây và chạy lại sau mỗi vòng sửa.
- Có tới 2 vòng tự sửa, các mục được sửa lần lượt.
- 2 lượt sửa bằng Haiku bị cắt vì hết token.
- Lần chấm cuối lỗi nên người dùng chờ mà không có kết quả.

## Mục tiêu

- Viết xong là bài mở khóa ngay, người dùng đọc và sửa được.
- Lỗi luật code bắt được thì AI đề xuất bản sửa cạnh từng mục. Người dùng bấm "Nhận" hoặc "Bỏ". Không có gì ghi vào bài khi người dùng chưa nhận.
- AI chấm kỹ (judge) chỉ chạy khi người dùng bấm "Chấm kỹ (AI)".

Không làm: đổi bộ rule, đổi prompt viết, dùng thêm API key.

## Cách làm đã chọn

Người dùng chọn "hiện đề xuất để bấm nhận hoặc bỏ", không chọn "AI sửa thẳng vào bài".

Các cách đã cân nhắc:

1. Giữ tự sửa nhưng làm nhanh hơn (song song, bỏ judge trong vòng sửa). Vẫn khóa bài, người dùng không kiểm soát được thay đổi.
2. Lưu bài ngay, AI sửa thẳng ở nền. Nhanh nhưng bài đổi dưới tay người đang đọc.
3. Lưu bài ngay, AI đưa đề xuất, người dùng duyệt (đã chọn).

## Thiết kế

**Viết bài (`draft/generate`)**: viết các mục và FAQ như hiện tại, rồi chấm bằng luật code (không judge), lưu bản nháp kèm báo cáo, trả `report` và `done`. Bỏ vòng `repair` khỏi bước này.

**Đề xuất sửa (endpoint mới `POST draft/fix-proposals`)**: chấm bằng luật code, gom lỗi theo mục như `repair` đang làm (theo `quote`), bỏ các lỗi người dùng đã bỏ qua. Mỗi mục có lỗi được gửi AI sửa (`section-fix`). Tối đa 3 mục chạy cùng lúc. Xong mục nào thì trả ngay một sự kiện `proposal` của mục đó (`sectionIndex`, `text`, `claims`, danh sách lỗi nó sửa). Mục mà AI trả dở thì bỏ qua và báo một dòng. Không lưu gì.

**Nút "Sửa" ở từng lỗi (`draft/fix`)**: chạy theo cách trên nhưng chỉ cho lỗi đó, trả đề xuất thay vì lưu thẳng. Bỏ lượt judge làm mốc so sánh.

**Web**: viết xong thì tự gọi `draft/fix-proposals` nếu báo cáo có lỗi sửa được. Mỗi mục có đề xuất hiện bản so sánh (dùng `diff-view` có sẵn) với nút "Nhận" và "Bỏ". Trên cùng có "Nhận tất cả". Nhận thì thay chữ của mục và lưu bằng autosave như khi người dùng gõ. Sau đó chấm lại bằng luật code. Trạng thái đề xuất đổi từ một đề xuất thành một đề xuất cho mỗi mục. Trong lúc AI đang nghĩ đề xuất, người dùng vẫn sửa được bài. Mục nào người dùng sửa tay thì đề xuất của mục đó bị bỏ, vì nó dựa trên chữ cũ.

**Hết token với Haiku**: thêm chỗ cho phần suy luận khi gọi model Claude (`THINKING_HEADROOM` từ 2000 lên 4000 cho model `claude-*`) để `section-fix` không bị cắt.

**Khóa bài**: bước xin đề xuất không được giữ khóa bài, vì nó không ghi gì và nếu giữ khóa thì autosave của người dùng bị từ chối.

**Giới hạn đã biết**: đề xuất không được lưu, rời tab bài viết thì mất và phải xin lại. Lỗi không có đoạn trích (độ dài title, meta, vị trí từ khóa) không có đề xuất, người dùng sửa tay.

## Phần để người làm tự quyết

- Câu chữ trên nút và thông báo, theo giọng các nút hiện có.
- Cách chạy song song trong writer (luồng hay async), miễn là sự kiện SSE ra đúng thứ tự từng mục.

## Kiểm tra

- Test writer: `generate` không còn gọi `section-fix` và không gọi judge; `fix-proposals` trả một đề xuất mỗi mục có lỗi, không lưu phiên bản mới; mục bị cắt không có đề xuất.
- Test web: nhận một đề xuất thay đúng mục; sửa tay một mục thì đề xuất của mục đó mất.
- Đo lại một lượt viết thật: thời gian từ lúc mục cuối viết xong đến lúc bài mở khóa phải dưới 5 giây.
