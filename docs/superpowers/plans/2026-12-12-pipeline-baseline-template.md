# Mẫu baseline pipeline SEO Hupuna — bước 0

> **Mục đích:** Marketing điền hoặc xác nhận dữ liệu để đo hiện trạng trước khi điều chỉnh pipeline. Đây là mẫu trống; không điền đề bài, từ khóa, nguồn, thông tin Hupuna hay điểm số thay Marketing.
>
> **Quy ước bảo mật:** Chỉ đưa dữ liệu được phép dùng cho thử nghiệm. Xóa thông tin cá nhân, thông tin khách hàng và bí mật kinh doanh không cần thiết. Không đưa API key hoặc credential vào tài liệu.

## 1. Thông tin đợt đo

| Trường | Marketing điền/xác nhận |
|---|---|
| Người phụ trách bộ dữ liệu |  |
| Người xác nhận nội dung/nguồn Hupuna |  |
| Ngày chuẩn bị bộ dữ liệu |  |
| Ngày chạy baseline |  |
| Phiên bản ứng dụng đang đo (commit/tag hoặc mã nội bộ) |  |
| Phiên bản cấu hình/model được phép dùng |  |
| Thị trường/ngôn ngữ |  |
| Ghi chú về dữ liệu đã ẩn danh |  |

## 2. Bộ 20 case viết bài

Điền 20 case thực tế đã được Marketing chọn. Phân bổ theo spec: 5 tư vấn, 5 sản phẩm, 5 nghiên cứu, 5 viết lại; trong đó 12 case dùng để điều chỉnh và 8 case giữ riêng làm holdout. Mỗi case cần cùng một gói đầu vào được dùng nguyên vẹn khi so phiên bản: yêu cầu/brief, từ khóa, dữ liệu sản phẩm hoặc thông tin Hupuna được phép dùng, nguồn tham chiếu cần thiết và điều kiện nghiệm thu.

Không đưa nội dung holdout cho người điều chỉnh prompt/pipeline xem trước khi khóa phiên bản. Để trống cho Marketing chọn và xác nhận case, không tạo dữ liệu mẫu thay họ.

| Mã case | Tập | Loại bài (tư vấn / sản phẩm / nghiên cứu / viết lại) | Đề bài/brief hoặc đường dẫn nội bộ | Từ khóa chính/phụ hoặc mã bộ từ khóa | Nguồn và tài liệu đầu vào được phép | Rủi ro cần thể hiện (thiếu nguồn / mâu thuẫn / nhiều intent / thiếu thông tin Hupuna / khác) | Marketing xác nhận (tên/ngày) |
|---|---|---|---|---|---|---|---|
| C01 | Điều chỉnh |  |  |  |  |  |  |
| C02 | Điều chỉnh |  |  |  |  |  |  |
| C03 | Điều chỉnh |  |  |  |  |  |  |
| C04 | Điều chỉnh |  |  |  |  |  |  |
| C05 | Điều chỉnh |  |  |  |  |  |  |
| C06 | Điều chỉnh |  |  |  |  |  |  |
| C07 | Điều chỉnh |  |  |  |  |  |  |
| C08 | Điều chỉnh |  |  |  |  |  |  |
| C09 | Điều chỉnh |  |  |  |  |  |  |
| C10 | Điều chỉnh |  |  |  |  |  |  |
| C11 | Điều chỉnh |  |  |  |  |  |  |
| C12 | Điều chỉnh |  |  |  |  |  |  |
| C13 | Holdout |  |  |  |  |  |  |
| C14 | Holdout |  |  |  |  |  |  |
| C15 | Holdout |  |  |  |  |  |  |
| C16 | Holdout |  |  |  |  |  |  |
| C17 | Holdout |  |  |  |  |  |  |
| C18 | Holdout |  |  |  |  |  |  |
| C19 | Holdout |  |  |  |  |  |  |
| C20 | Holdout |  |  |  |  |  |  |

### Xác nhận phân bổ case

| Loại bài | Số case mục tiêu | Mã case đã chọn | Đã đủ? |
|---|---:|---|---|
| Tư vấn | 5 |  |  |
| Sản phẩm | 5 |  |  |
| Nghiên cứu | 5 |  |  |
| Viết lại | 5 |  |  |
| Điều chỉnh | 12 |  |  |
| Holdout | 8 |  |  |

## 3. Sáu bộ từ khóa nghiên cứu

Chuẩn bị hai bộ cho mỗi số lượng seed: 1, 3 và 5. Marketing cung cấp seed và nhãn liên quan/hữu ích chuẩn để đối chiếu. Không dùng SERP trả phí ở bước nghiên cứu từ khóa. Không điền volume nếu không có nguồn dữ liệu hợp lệ; ghi rõ “không có” thay vì ước đoán.

| Mã bộ | Số seed | Seed keyword do Marketing cung cấp | Nhóm sản phẩm/giới hạn ngữ cảnh | Danh sách từ liên quan chuẩn hoặc nơi lưu | Người xác nhận/ngày |
|---|---:|---|---|---|---|
| K01 | 1 |  |  |  |  |
| K02 | 1 |  |  |  |  |
| K03 | 3 |  |  |  |  |
| K04 | 3 |  |  |  |  |
| K05 | 5 |  |  |  |  |
| K06 | 5 |  |  |  |  |

## 4. Điều kiện chạy và ghi nhận kỹ thuật

Chạy cùng đầu vào, model và cấu hình cho hai phiên bản. Lưu riêng thời gian dịch vụ thực, không gộp thời gian chờ hoặc thao tác của người dùng. Đánh dấu cache nóng/lạnh; không so một lượt cache nóng với một lượt cache lạnh mà không ghi chú. Lưu đầu ra HTML và dữ liệu đo theo mã case, không chèn thông tin nhạy cảm.

| Mã case/bộ từ khóa | Phiên bản nội bộ | Cache (lạnh/nóng/không rõ) | Bắt đầu (múi giờ) | Kết thúc | Tổng thời gian dịch vụ (giây) | Thời gian từng bước (tên bước: giây) | Model thực tế theo bước | Prompt ID/phiên bản theo bước | Số lần gọi theo bước | Input token theo bước | Output token theo bước | Tổng token | Credit theo nguồn | Chi phí (nếu biết) | HTML/đầu ra lưu tại | Ghi chú lỗi/retry/timeout |
|---|---|---|---|---|---:|---|---|---|---:|---:|---:|---:|---|---|---|---|
|  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |

Nếu provider không trả token, credit, chi phí hoặc thời gian theo bước, ghi **“không được cung cấp”**; không tự suy ra. Với lượt nghiên cứu từ khóa, ghi thêm số seed, số từ duy nhất thu được, số từ được Marketing xác nhận hữu ích và thời điểm kết thúc trả kết quả.

| Mã bộ | Phiên bản nội bộ | Cache (lạnh/nóng) | Thời gian trả kết quả (giây) | Số từ duy nhất | Số từ hữu ích theo nhãn Marketing | Số lượt gọi | Token/credit nếu có | Lỗi hoặc nguồn không phản hồi |
|---|---|---|---:|---:|---:|---:|---|---|
|  |  |  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |  |  |

## 5. Chấm mù hai phiên bản

### Quy tắc giữ mù

1. Người điều phối tạo mã hiển thị ngẫu nhiên cho mỗi đầu ra, chẳng hạn `X-…` và `Y-…`; không để tên model, prompt, nhánh, thứ tự phiên bản hoặc metadata nhận diện trong phiếu chấm.
2. Lưu bảng ánh xạ giữa mã chấm và phiên bản A/B riêng, chỉ người điều phối được xem. Không đặt bảng ánh xạ trong bản phiếu gửi người chấm.
3. Xáo trộn thứ tự hai đầu ra độc lập cho từng case. Người chấm không được xem đầu ra còn lại, lịch sử chạy, bảng ánh xạ hay ghi chú triển khai trước khi hoàn tất chấm.
4. Dùng cùng case và cùng gói đầu vào cho hai phiên bản. Chấm riêng từng đầu ra; ghi thời gian sửa thực tế từ khi mở bản đến khi đủ điều kiện duyệt, trừ thời gian nghỉ.
5. Chỉ mở ánh xạ sau khi phiếu đã khóa và chấm xong. Ghi người mở, ngày và lý do nếu cần mở sớm.

### Bảng ánh xạ nội bộ — tách riêng, không gửi người chấm

| Mã case | Mã chấm ngẫu nhiên 1 | Phiên bản (A/B) | Mã chấm ngẫu nhiên 2 | Phiên bản (A/B) | Người tạo ánh xạ/ngày | Ngày mở mù |
|---|---|---|---|---|---|---|
|  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |

### Thang điểm

Chấm mỗi tiêu chí từ 0 đến 5: **0** = sai hoặc thiếu nghiêm trọng; **3** = đạt sau chỉnh sửa nhẹ; **5** = có thể dùng ngay theo yêu cầu. Ghi nhận xét/lỗi cụ thể để giải thích điểm. Điểm quy đổi là `điểm / 5 × trọng số`; tổng tối đa 100.

| Tiêu chí | Trọng số | Điểm 0–5 | Điểm quy đổi | Nhận xét/lỗi cụ thể |
|---|---:|---:|---:|---|
| Chính xác dữ kiện | 25 |  |  |  |
| Đúng intent | 20 |  |  |  |
| Tiếng Việt | 15 |  |  |  |
| Chiều sâu/nội dung hữu ích | 15 |  |  |  |
| Liên kết | 10 |  |  |  |
| Onpage | 10 |  |  |  |
| Phù hợp thương hiệu | 5 |  |  |  |
| **Tổng** | **100** |  |  |  |

### Phiếu chấm cho từng đầu ra (sao chép mỗi case × mỗi đầu ra)

| Trường | Người chấm điền |
|---|---|
| Mã case |  |
| Mã chấm ẩn |  |
| Người chấm/ngày |  |
| Phút sửa thực tế (trừ thời gian nghỉ) |  |
| Sẵn sàng duyệt sau sửa? |  |
| Tổng điểm quy đổi / 100 |  |
| Lỗi cần sửa (mô tả cụ thể, có thể ghi nhiều lỗi) |  |
| Lỗi dữ kiện có mức độ rủi ro? Mô tả |  |
| Ghi chú khác |  |

## 6. Khóa dữ liệu và xác nhận hoàn tất baseline

| Hạng mục | Người xác nhận | Ngày | Ghi chú/đường dẫn lưu |
|---|---|---|---|
| Đủ 20 case đúng phân bổ và loại bài |  |  |  |
| Đủ 6 bộ từ khóa (hai bộ mỗi cỡ 1/3/5 seed) |  |  |  |
| Đầu vào và nguồn được phép dùng đã khóa |  |  |  |
| Đã lưu đầu ra, HTML và số đo kỹ thuật của baseline |  |  |  |
| Đã tạo ánh xạ chấm mù riêng và xáo trộn thứ tự |  |  |  |
| Phiếu chấm Marketing đã khóa trước khi mở ánh xạ |  |  |  |
| Đã xác nhận các trường không được cung cấp được ghi rõ, không ước đoán |  |  |  |

**Baseline hoàn tất khi:** dữ liệu đầu vào, đầu ra và số đo kỹ thuật được lưu; đủ phiếu chấm mù Marketing cho 20 case; và bảng ánh xạ chỉ được mở sau khi khóa phiếu chấm. Nếu thiếu đánh giá Marketing, ghi kết quả là tạm thời, chưa kết luận chất lượng.
