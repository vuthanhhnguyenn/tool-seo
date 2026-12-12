# Hupuna SEO — Kế hoạch thiết kế lại giao diện và ổn định thao tác

12/12/2026 · Kế hoạch triển khai

Tiến độ trên nhánh `ui/stabilize-workflows`: đợt 1 đã sửa UX01–06, cải thiện retry autosave và cảnh báo khi rời trang lúc còn thay đổi chưa lưu. Cần kiểm tra tiếp editor khi chuyển route, mở hai tab và gián đoạn luồng AI trên phiên có dữ liệu thật. Đợt 2 đang triển khai: đã thêm menu điều hướng mobile, khung trang dùng chung, trạng thái tiêu đề editor và bố cục soạn thảo theo chiều rộng thực của vùng nội dung. Giữ màu Hupuna. Headless smoke test: `/writing` tại 390, 768, 1023, 1024, 1279, 1280, 1366 px; `/writing/[id]` với bài giả lập tại 360–1920 px (không tràn, header cuộn trên mobile, mục lục và bảng SEO cạnh bài khi đủ rộng); `/writing/new`, `/research`, `/competitors` tại 390 và 1366 px; menu mobile mở/đóng, Escape và chạm backdrop. API preview được mô phỏng lỗi 503, trừ dữ liệu bài giả lập, nên nội dung thật và thao tác phụ thuộc BE vẫn cần nghiệm thu khi phiên khả dụng. Các đợt viết bài, từ khóa, đối thủ và các màn còn lại đang tiếp tục.

Đợt 5 đang xử lý: bỏ tiêu đề khung bị lặp ở trang lượt nghiên cứu, cho bảng từ khóa cuộn riêng trên màn hẹp và để thanh thao tác nhiều từ khóa tự xuống dòng. Đã thêm `TaskLoading` cho các lượt AI viết dàn ý, viết bài, rà/sửa, chấm bài, tra cứu nguồn, tạo từ khóa ngữ nghĩa và xử lý đối thủ; chỉ hiện phần trăm khi có tiến độ thật. Đã sửa câu mô tả đầu trang và hướng dẫn theo ngữ cảnh thao tác. Typecheck monorepo và build FE/BE qua; lint FE không lỗi, còn ba cảnh báo ở màn đối thủ. Bản preview hiện thiếu cấu hình BE, nên cần kiểm tra lại bảng với dữ liệu lượt nghiên cứu khi BE khả dụng.

Mục tiêu là giúp marketing luôn nhận biết mình đang làm bài nào, nội dung đã lưu tới đâu và bước tiếp theo là gì. Ưu tiên bảo toàn bản sửa, thao tác đúng đối tượng, sau đó tới tốc độ và hình thức. Giữ đầy đủ chức năng và màu chủ đạo hiện hành. Triển khai lần lượt theo luồng để có thể hoàn nguyên từng phần.

## 1. Kết quả khảo sát

Bản local ở cổng 3000 yêu cầu đăng nhập. Khảo sát bằng Chrome chạy ẩn trên bản sao mã FE tại cổng 3216 với phản hồi giả lập. Đã mở /writing, /writing/new, /research, /competitors, /data, /rules ở chiều rộng 390, 768, 1024, 1366 px, cao 768 px. Đã thử chuyển chế độ đối thủ, mở viết lại và tùy chỉnh, đổi kích thước, tìm bài khi phản hồi chậm và API lỗi. Dữ liệu nhiều hàng, phiên đăng nhập thật, editor chi tiết, tác vụ nền và xuất bài còn cần kiểm tra tương tác ở đợt 0.

| Mã | Cách tái hiện và quan sát | Hướng xử lý và điều kiện đạt |
|---|---|---|
| UX01 · P1 | 768 px, Đối thủ → Từ khóa, trang rộng 890 px. Đổi Domain, rộng 1058 px, mất nút phân tích ngoài mép phải. Tại 390 px, chế độ từ khóa rộng 480 px. | competitor-dashboard.tsx đang ép cùng hàng từ sm. Tách chọn chế độ và form, cho ô nhập co theo vùng thực, xuống dòng trước khi thiếu chỗ. Cả ba chế độ dùng được bằng bàn phím, không kéo ngang toàn trang. |
| UX02 · P1 | Mở /competitors ở 390 px, kéo rộng lên 1280 px. Nền chọn menu nằm ở y=64 trong khi mục đang mở ở y=367. Tải lại mới khớp. | sidebar.tsx đo vị trí theo path. Gắn nền trực tiếp vào link active và aria-current. Thử đổi chiều rộng hai chiều, zoom và tải font chậm. |
| UX03 · P1 | Danh sách mẫu có pageType product hiện Bài blog. Writer summary còn thiếu page_type, schema shared bỏ trường và FE mặc định blog. | Đi xuyên writer/models.py, views.py, packages/shared/src/writing.schema.ts, article-contract.ts và article-list.tsx. Trả loại thật từ bản ghi, rollout tương thích dạng cũ. Thiếu giá trị hiện “Chưa rõ”. Cờ nghiên cứu tách biệt kiểu bài. So danh sách với chi tiết sau đổi loại, nhân bản và tải lại. |
| UX04 · P1 | Nhập xyz với phản hồi chậm 2 giây. Sau 900 ms hàng cũ còn nút mở, nhân bản và xóa, chưa có tín hiệu cập nhật. | Gắn dữ liệu với bộ lọc đã trả về, báo đang cập nhật từ lúc nhập, khóa thao tác trên kết quả cũ. Chỉ áp dụng phản hồi mới nhất. Thử gõ, xóa nhanh rồi đổi trạng thái, kể cả khi lỗi. |
| UX05 · P2 | Kết quả tìm kiếm rỗng báo “Chưa có bài viết nào” dù danh sách ban đầu có 3 bài. | Phân biệt tài khoản trống với lọc rỗng. Cho tạo bài hoặc xóa bộ lọc tương ứng. |
| UX06 · P2 | /research khi nhóm sản phẩm trả 503 vừa báo lỗi vừa hiện “Đang tải nhóm…”. | runs.tsx dùng trạng thái riêng cho đang tải, rỗng và lỗi. Thử lại riêng nguồn lỗi, giữ seed và các tùy chọn. |

![Lỗi thanh nhập Domain ở 768 px](../reports/2026-12-12-domain-768.png)

### Rủi ro P0 cần xác minh trước khi đổi khung

Trong writing/[id]/_utils/use-autosave.ts, flush lấy nội dung ra khỏi pending trước khi gửi. beforeunload chỉ nhìn pending. Có khoảng thời gian đang lưu nhưng thiếu cảnh báo. Đây là phát hiện khi đọc code, chưa xác nhận mất dữ liệu thực tế.

- [ ] Làm chậm lưu A, gõ B, đổi tab nội bộ, Back, chuyển bài và tải lại ở từng thời điểm. Thử A lỗi khi B đang gửi, B lỗi sau A thành công. So nội dung sau mở lại với lần sửa mới nhất.
- [ ] Theo dõi phiên bản đã xác nhận theo từng bài, gồm đang chờ và đang gửi. Chỉ hiện “Đã lưu” khi bản mới nhất được xác nhận. Lỗi giữ nguyên bản sửa, cho thử lại trực tiếp. Điều hướng nội bộ chờ lưu hoặc hỏi rõ trước khi bỏ. Cảnh báo trình duyệt khi thoát có thay đổi chưa lưu.
- [ ] Trong khi AI viết, sửa đoạn tay rồi ngắt mạng, nối lại, bấm dừng, thử lại và mở hai tab cùng bài. Kiểm tra trùng job, ghi đè và phản hồi đến muộn. Nếu cần kiểm soát phiên bản phía server, tách thay đổi hợp đồng riêng trước khi triển khai.

## 2. Thiết kế đề xuất

Giữ navy #0b1f4d, xanh #1f6bff, cyan #19c6ff và nền sáng #eef3ff từ globals.css. Dùng nền trắng cho nội dung dài, giảm quầng sáng, nền chấm và khung lồng nhau. Dành xanh cho hành động chính và mục đang chọn. Trạng thái luôn có chữ. Kiểm tra tương phản chữ thường 4.5:1, dùng sắc xanh đậm hơn khi cần. Cập nhật docs/design/README.md cùng đợt khung vì bảng màu cũ khác CSS.

### Khung chung

- Từ 1024 px, thanh điều hướng rộng 224 px và luôn hiện nhãn để tránh nhãn focus bị cắt trong vùng cuộn. Dưới 1024, mở menu có nhãn bằng nút. Tính ngưỡng theo chiều rộng còn lại khi hai panel cùng mở.
- Một hàng tiêu đề gồm đường về, tên đối tượng, trạng thái và hành động chính. Tên dài có thể đọc đầy đủ bằng bàn phím và chạm. Các hành động phụ trong menu có nhãn. Xóa tách khỏi thao tác thường dùng, xác nhận đúng tên và số lượng.
- Một vùng cuộn chính. Thanh cố định có khoảng bù khi nhảy đến lỗi hoặc H2. Bảng rộng cuộn riêng, có dấu hiệu còn cột. Hàng trên màn hẹp có thể mở chi tiết đủ trường. Nút trợ lý tránh vị trí lưu, menu và ô nhập khi bật bàn phím.
- Hộp thoại quản lý focus, Escape, trả focus về nút mở, giữ vị trí cuộn. Khi có nội dung chưa lưu phải xác nhận trước khi bỏ. Thông báo thành công ngắn, lỗi cần xử lý đặt ngay cạnh đối tượng kèm thử lại. Hỗ trợ giảm chuyển động và focus rõ.

### Trọng tâm là trình viết

~~~text
‹ Bài viết   Thùng carton 3 lớp   Đang lưu…   Lịch sử   [Kiểm tra]
Tổng quan       Dàn ý       Soạn bài       Duyệt và xuất
Mục lục        | Tiêu đề và nội dung đang sửa | Kiểm tra · 2 cần sửa
  Mở bài       |                              | Đi tới đoạn
  H2 đang đọc  | Vùng đọc khoảng 65–80 ký tự  | Đề xuất → Xem thay đổi
  H2 tiếp      |                              | Nhận / Bỏ
~~~

Khi thiếu chỗ, thu mục lục trước, sau đó đưa bảng kiểm vào ngăn mở theo yêu cầu. Trên điện thoại chỉ mở một ngăn phụ, đóng ngăn trả về đoạn và con trỏ cũ. Tách rõ trạng thái AI và trạng thái lưu. Từ lỗi đi được đến đoạn, xem trước sửa, nhận hoặc bỏ, quay lại lỗi tiếp theo. Duyệt vẫn do người thực hiện. Lỗi mức H cần sửa hoặc lý do cho qua, mức W cho phép tiếp tục.

## 3. Các đợt thực hiện và đối chiếu tính năng

Đường dẫn FE dưới đây tính từ apps/web/src/app. Mỗi đợt có một thay đổi độc lập, giữ URL cũ, so đầu vào và kết quả thao tác trước/sau bằng cùng dữ liệu. Chỉ bỏ giao diện cũ sau khi đối chiếu xong các chức năng tương ứng.

| Đợt | Công việc và điểm chạm | Điều kiện bàn giao |
|---|---|---|
| 0 · Ghi nhận | Lập danh mục từng nút, phím tắt, quyền, điều kiện bật/tắt, API và kết quả theo route. Chụp mốc trước sửa. Dựng mẫu rỗng, nhiều hàng, tiêu đề dài, bản cũ, bản đã sửa, job dở và lỗi. | Mỗi chức năng có ca thao tác, người kiểm và bằng chứng. Ghi thời gian, số bước và số lần phải quay lại của 3 luồng chính. |
| 1 · Ổn định | Xác minh P0 ở editor, sửa UX01–06. Rà use-load.ts, use-autosave.ts và nơi gọi trước khi đổi hành vi dùng chung. | Thử lại sau lỗi không nhân đôi job. Dữ liệu cũ không ghi đè dữ liệu mới. Đạt từng điều kiện ở mục 1. |
| 2 · Khung | layout.tsx, globals.css, _components/sidebar.tsx, ui.tsx. Chuẩn hóa header, form, bảng, menu, trạng thái, hộp thoại. Thử trước trên Bài viết và Đối thủ. | Giữ đủ 7 đích điều hướng, Back/Forward, link trực tiếp và vị trí focus. Không tràn trang, kể cả sát ngưỡng đổi bố cục. |
| 3 · Viết | writing/_components và writing/[id]. Danh sách giữ tìm, lọc, mở, nhân bản, xóa. Tạo bài giữ blog, sản phẩm, viết lại, đọc link, nghiên cứu, nhiều intent, ghi chú, thông tin Hupuna, độ dài, giọng văn. | Đổi kiểu qua lại giữ dữ liệu phù hợp, không gửi trường ẩn sai loại. Mở lại bài cũ đúng loại, trạng thái và phiên bản. |
| 4 · Biên tập | article-header, outline-editor, draft-editor, section-nav, side-panel, versions-drawer, export-tab. Giữ sửa dàn ý, viết lại mục, trợ lý, SEO, FAQ, alt, link, lịch sử, so sánh, khôi phục, duyệt, sao chép HTML và metadata. | Tạo → sửa → kiểm tra → duyệt → xuất. Thử cả từ khóa trực tiếp và cụm chuyển sang. So heading, link, title, meta, focus keyword và nội dung người sửa. |
| 5 · Từ khóa | research và research/[id]. Tách form tạo khỏi lịch sử. Hiện tiến độ, bước hiện tại, thao tác tiếp theo. Giữ nhập nhiều dòng, vùng, nhóm, tùy chọn AI, volume, lọc, chọn hàng loạt, phân cụm, head, intent, map, ưu tiên, chuyển tiếp. | Chọn nhiều → lọc → đổi cụm → quay lại vẫn thấy số mục bị ảnh hưởng. Giữ lý do AI, bản sửa và hoàn tác. Chạy lại báo số chỉnh sửa sẽ mất. |
| 6 · Đối thủ | competitors/_components. Tách thanh nguồn và điều kiện. Giữ nhập cụm, từ khóa, domain, lọc chủ đề, cây trang, tổng quan, từ khóa đề xuất, dàn ý, duyệt, chuyển sang viết. | Đổi nguồn không dùng nhầm dữ liệu. Hủy hoặc lỗi không mất input. Tránh gửi hai lượt khi Enter rồi bấm nút. Giữ xác nhận chi phí. |
| 7 · Các màn còn lại | /, /data, /rules, /login. Tổng quan ưu tiên tiếp tục việc dở. Giữ đồng bộ, catalog, thông tin công ty, quản lý rule, từ cấm, playground, đăng nhập, hiện mật khẩu và quay về trang yêu cầu. | Lỗi từng nguồn cho phép thử lại độc lập. Kiểm tra đăng nhập hết hạn giữa thao tác, điều hướng và trợ lý toàn cục. |
| 8 · Nghiệm thu | Đối chiếu danh mục đợt 0, đo lại cùng nhiệm vụ. Ghi ảnh và kết quả theo màn hình. | Đủ chức năng, không còn lỗi mất dữ liệu hoặc chặn luồng chính. Đợt nào trượt thì hoàn nguyên riêng đợt đó. |

## 4. Kiểm tra lỗi chỉ xuất hiện khi sử dụng

| Tình huống | Thao tác cần thử | Kết quả mong đợi |
|---|---|---|
| Bố cục | 360, 390, 768, 1024, 1280, 1366, 1440 px, chiều cao 600 và 768, zoom 125%, 150%, 200%, xoay khi menu mở | Không che nút, focus, thanh lưu hoặc nội dung lỗi. Kiểm tra cả mép trên/dưới ngưỡng đổi layout. |
| Nội dung thật | URL dài liền mạch, tiêu đề 200 ký tự, bảng rộng, 300 từ khóa, nhiều H2, bài 3.000 từ | Nhảy mục đúng, cuộn độc lập khi cần, không mất thao tác cuối hàng. |
| Gõ tiếng Việt | Telex, Enter khi đang ghép chữ, dán nhiều dòng, hoàn tác, chọn văn bản rồi bật trợ lý | Không gửi sớm, mất dấu, nhảy con trỏ hoặc thay sai đoạn. |
| Mạng và job | Chậm 2–10 giây, 401/429/503, mất mạng lúc lưu, ngắt luồng AI, tải lại giữa job, double click | Có trạng thái rõ, biết dữ liệu nào đã lưu, thử lại an toàn và không tạo việc trùng. |
| Bàn phím và cảm ứng | Tab, Shift+Tab, Enter, Escape, bàn phím ảo, chạm ngoài popover | Tới được mọi hành động, không kẹt focus, có nhãn truy cập, mục tiêu chạm chính khoảng 44 px. |

Ba nhiệm vụ đo với marketing gồm tạo và xuất bài từ một từ khóa, chuyển cụm qua đối thủ tới dàn ý, sửa và khôi phục bài cũ sau lỗi lưu. Ghi riêng thời gian chờ máy và thời gian thao tác. Mục tiêu đề xuất là hoàn tất cả ba không cần hướng dẫn, giảm số lần quay lại và không tăng thời gian thao tác trung vị. Kiểm tra bằng Chrome và Edge, xác minh bàn phím ảo trên thiết bị thật trước khi kết luận hỗ trợ di động.

## 5. Quan hệ với kế hoạch pipeline

Đợt 0–2 có thể chạy độc lập với benchmark nội dung. Khi cùng sửa trạng thái nghiên cứu, cấu trúc dàn ý hoặc cảnh báo chứng cứ, thống nhất schema và mẫu phản hồi trước đợt 3–6. Tách thay đổi UI khỏi thay đổi model để đo được nguyên nhân chênh lệch. Không cần đổi framework để thử bố cục đề xuất.
