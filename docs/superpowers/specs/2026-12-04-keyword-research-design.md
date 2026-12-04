# Thiết kế: Nghiên cứu từ khóa (giai đoạn A, bước 1 đến 4)

Ngày 2026-12-04. Trạng thái: đã duyệt 2026-12-04.

## 1. Mục đích

Người làm marketing nhập 1 đến 5 từ khóa gốc và chọn một nhóm sản phẩm, rồi nhận về danh sách cụm từ khóa. Mỗi cụm là một nhu cầu tìm kiếm, có tên, từ khóa chính, ý định tìm kiếm và lý do gộp. Danh sách này là đầu vào của giai đoạn B.

## 2. Mục tiêu và ngoài phạm vi

**Mục tiêu**
- Chạy được bước 1 đến 4 trên giao diện web, thử trước với nhóm Hộp carton (87 sản phẩm, gồm mọi nhóm con).
- Mọi quyết định của AI có lý do, độ chắc chắn và sửa được.
- Không tốn lượt tìm kiếm khi người dùng chưa đồng ý.

**Ngoài phạm vi**
- Bước 5 trở đi.
- Tự lấy lượt tìm từ Google, Search Console, Ahrefs.
- Cào trực tiếp Google, kể cả gợi ý khi gõ.

**Coi là thất bại nếu:** cụm gộp sai mà không biết vì sao, AI tự đặt ra thuộc tính sản phẩm hay lượt tìm, hoặc một lượt chạy đốt hết hạn mức tìm kiếm.

## 3. Ràng buộc đã kiểm tra ngày 2026-12-04

| Nguồn | Thực tế |
|---|---|
| hupuna.com `wp-json/wp/v2/posts`, `pages` | Đọc công khai. 917 bài, 16 trang |
| hupuna.com `wp-json/wc/store/v1/products` | Đọc công khai. 291 sản phẩm, 50 nhóm, có thuộc tính |
| Geekflare `POST /search`, chế độ thường | 20 kết quả đủ URL. 2 điểm mỗi lượt, 1 lượt mỗi giây. Còn 496 điểm, tài liệu ghi cấp 500 điểm mỗi tháng |
| Geekflare, chế độ `serp: true` | 1/5 lượt thử thành công, phần lớn kết quả thiếu URL |
| Gợi ý khi gõ | API không có |

Chỉnh được quốc gia (`location: vn`), không chỉnh được ngôn ngữ. Kết quả mẫu lưu ở `apps/api/data/serp-samples/` (không đưa lên git).

## 4. Các cách đã cân nhắc

| Cách | Được | Mất |
|---|---|---|
| **1. Trọn bước 1–4 kèm một trang web (đã chọn)** | Duyệt, sửa và trình bày được | Lâu nhất |
| 2. Trọn bước 1–4, chỉ API | Xong sớm hơn | Khó duyệt cụm và từ AI chưa chắc |
| 3. Chỉ phân cụm từ danh sách dán sẵn | Kiểm phần khó nhất sớm | Chưa có thu thập và lọc |

Người dùng chọn cách 1 vì phần A cần người xem lại kết quả AI.

## 5. Luồng

API tìm kiếm là Geekflare `POST https://api.geekflare.com/search`, header `x-api-key`, key trong `GEEKFLARE_API_KEY`. Gọi từ BE, viết sau một lớp adapter để đổi nhà cung cấp.

### Bước 1. Dữ liệu nền (không dùng AI)
- Nút "Đồng bộ website": đọc bài, trang, sản phẩm, nhóm sản phẩm. Chạy lại thì cập nhật theo id.
- Catalog gồm: tên, link, nhóm, thuộc tính, mô tả dạng chữ thuần. Ô không đọc được để trống. Không lấy giá.
- Cấu hình nhập tay: tên thương hiệu, hotline hoặc Zalo, khu vực giao hàng, danh sách đối thủ.

### Nhóm thử: Hộp carton

| Nhóm con | Sản phẩm |
|---|---|
| Hộp carton sóng thông dụng (gồm hộp đựng quần áo, thùng chuyển nhà, thùng hàng gia dụng) | 19 |
| Hộp ship COD sẵn (gồm hộp nắp đối, hộp nắp gài) | 36 |
| Sản xuất hộp carton theo yêu cầu (gồm thùng đựng nông sản) | 28 |

Số lấy từ danh mục WooCommerce ngày 2026-12-04, nhóm cha có 87 sản phẩm. "Hộp carton cứng cao cấp" (58 sản phẩm, hộp quà) là nhóm gốc khác, chưa nằm trong đợt thử.

- Chọn nhóm cha thì gồm mọi nhóm con.
- Mỗi từ khóa được gắn nhóm con cụ thể nhất (FI-02). Bảng từ khóa và danh sách cụm lọc được theo nhóm con.
- Trần lượt tra được chia đều cho các nhóm con có từ, để không nhóm nào chiếm hết.

### Bước 2. Thu thập
- Đầu vào: 1 đến 5 từ gốc, một nhóm sản phẩm.
- Nguồn từ: từ gốc (`seed`), AI sinh từ catalog (`ai`, tối đa 50 mỗi từ gốc). Với từ gốc, sau khi người dùng duyệt ở cổng hạn mức thì thử một lượt `serp: true` để lấy "Mọi người cũng hỏi" và tìm kiếm liên quan (`paa`, `related`). Lỗi thì bỏ qua và ghi chú.
- Chưa có khu vực giao hàng thì không sinh biến thể theo địa danh.

### Bước 3. Lọc
- Code làm trước: gộp trùng sau khi bỏ dấu và chuẩn hóa khoảng trắng, loại từ chứa tên đối thủ, loại từ lượt tìm thấp (chỉ khi có file Keyword Planner).
- AI phân loại theo lô: giữ hay loại, lý do trong danh mục, nhóm sản phẩm, độ chắc chắn.
- Độ chắc chắn dưới 0.7 vào danh sách "cần xem". Từ bị loại vẫn lưu và khôi phục được.

### Cổng hạn mức
Trước bước 4, tool hiện số từ cần tra, số đã có trong bộ nhớ đệm, số điểm sẽ tốn và số điểm còn lại. Mỗi lượt chạy có trần, mặc định 20 lượt tra. Người dùng đồng ý mới tra. Thứ tự tra: từ gốc, rồi lượt tìm (nếu có), rồi độ chắc chắn. Từ ngoài trần ở trạng thái "chờ tra". Cổng này có ở cả chế độ chạy một mạch.

### Bước 4. Phân cụm
- Tra mỗi từ ở chế độ thường, lấy 20 kết quả, lưu kèm ngày. Dùng lại nếu chưa quá 30 ngày.
- Ghi vị trí của hupuna.com trong 20 kết quả.
- Chuẩn hóa URL trước khi so: bỏ giao thức, `www`, query string, phần sau `#`, gạch chéo cuối.
- So top 10 của mỗi từ với từ đại diện từng cụm, xét từ theo thứ tự ưu tiên:
  - trùng từ 7 URL: vào cụm (chọn cụm trùng nhiều nhất);
  - trùng 4 đến 6: AI quyết, ghi lý do;
  - từ 3 trở xuống: mở cụm mới.
- Chỉ so với từ đại diện để tránh gộp dây chuyền.
- Từ đại diện: có lượt tìm thì chọn từ cao nhất. Không có thì chọn từ trùng nhiều nhất với các từ còn lại, với điều kiện mọi thành viên vẫn trùng từ 4 URL với nó; không từ nào đạt thì giữ từ đầu tiên.
- AI đặt tên cụm (tối đa 6 từ), gán intent kèm ít nhất 3 URL top 10 làm bằng chứng.

## 6. Rule

Viết đủ rule của phần A đã có trong bản thiết kế rule: KW-01 đến KW-05, FI-01 đến FI-05, CL-01 đến CL-06, cùng PF-01, PF-03, PF-04, PF-06, PF-07, PF-08 và các rule chung áp cho quyết định (G-04, G-05, G-14). Mọi lượt gọi AI đi qua `AiCallService` và `runWithFixes`. Mục không đạt sau 2 lần sửa thì tách vào hàng chờ người xem, các mục khác chạy tiếp.

KW-02 liệt kê thêm nguồn `autocomplete`, hiện chưa dùng vì không có API.

## 7. Lưu trữ và sửa

- Bảng mới trong SQLite: sản phẩm, nhóm, bài và trang, cấu hình công ty, lượt chạy, từ khóa, kết quả tìm kiếm (đệm theo từ đã chuẩn hóa), cụm.
- Sửa được: trạng thái giữ hay loại, nhóm sản phẩm, thành viên cụm, từ đại diện, tên cụm, intent. Dùng `Editable<T>` để giữ cả bản AI và bản người sửa.
- Chạy lại một bước khi đã có chỉnh sửa: hỏi xác nhận, nói rõ mất bao nhiêu mục.

## 8. Giao diện

- Trang Dữ liệu: nút đồng bộ, danh sách nhóm và sản phẩm, form cấu hình.
- Trang Nghiên cứu: tạo lượt chạy, danh sách lượt chạy, tiến độ.
- Trang một lượt chạy: bảng từ khóa (lọc theo "cần xem", "đã loại"), cổng hạn mức, danh sách cụm kèm lý do, vị trí hupuna.com, nút sửa và quay về bản AI.

## 9. Lỗi

- Tra lỗi: thử lại tối đa 3 lần, vẫn lỗi thì từ đó vào hàng chờ, không chặn cả lượt (CL-06).
- Hết điểm: dừng tra, giữ kết quả đã có, báo rõ.
- AI lỗi hoặc không đạt rule: không lưu làm kết quả, đưa vào hàng chờ.
- Website không đọc được: giữ dữ liệu lần đồng bộ trước.

## 10. Kiểm thử

Test cho phần logic thuần: chuẩn hóa URL, đếm trùng, phân cụm, chọn từ đại diện, tính hạn mức, đọc dữ liệu WooCommerce, các rule. Test dùng dữ liệu mẫu đã lưu, không gọi API thật.

## 11. Thứ tự làm, mỗi lát thử được ngay

1. Dữ liệu nền và cấu hình.
2. Thu thập từ khóa.
3. Lọc và duyệt.
4. Cổng hạn mức, tra cứu, phân cụm.
5. File Keyword Planner (tùy chọn, làm sau cùng).

## 12. Do Claude tự quyết, người dùng kiểm lại

- Nhóm sản phẩm lấy theo danh mục WooCommerce của website.
- Trần mặc định 20 lượt tra mỗi lượt chạy.
- Ngưỡng độ chắc chắn 0.7, bộ nhớ đệm 30 ngày.
- Thử `serp: true` chỉ cho từ gốc.
- File Keyword Planner làm sau cùng.

## 13. Cần người dùng bổ sung (thiếu vẫn chạy được)

- Khu vực giao hàng, hotline hoặc Zalo.
- Danh sách công ty đối thủ.
- File CSV Keyword Planner nếu có.

## 14. Để người build quyết

Tên bảng và cột, cách chia module, cỡ lô khi gọi AI, cách hiện tiến độ.
