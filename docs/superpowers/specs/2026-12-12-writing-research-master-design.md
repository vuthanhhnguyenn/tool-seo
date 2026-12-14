# Hupuna · Tạo bài, sửa lỗi và chất lượng nội dung SEO

Bản thiết kế để duyệt ngày 12/12/2026 · Hướng C đã chọn · Người triển khai dự kiến GPT‑6 Luna

## Quyết định và phạm vi

Marketing cần tạo bài nhanh, kiểm soát các lựa chọn AI, đến đúng lỗi bằng một lần nhấn và giữ bản sửa. Ưu tiên tốc độ nghiên cứu trước số lượng từ. Giữ màu Hupuna, các chức năng hiện có, NestJS, FastAPI, MongoDB, proxy và quy trình con người duyệt trước khi xuất. Không ghi WordPress, thêm nhà cung cấp, mua thêm lượt hay đưa tên API lên giao diện. Nguồn chứng cứ nội bộ vẫn phải truy vết được.

Kế thừa [pipeline](2026-12-12-pipeline-upgrade-design.md), [bố cục cũ](2026-12-11-writing-editor-layout-design.md) và [kế hoạch UX](../plans/2026-12-12-ui-ux-redesign.md). Tài liệu này thay các quyết định về header, hiển thị bảng kiểm tra và điều hướng lỗi khi có khác biệt. Các kích thước, phím và cách xử lý trường hợp biên dưới đây là đề xuất thiết kế.

## Các hướng đã cân nhắc

- A. Chỉ sửa prompt và thu gọn CSS. Nhanh nhưng vẫn có thể chọn sai đoạn, thiếu căn cứ cho dữ kiện và lệch số lỗi.
- B. Chia form thành wizard và thêm tác nhân AI kiểm từng bước. Hướng dẫn kỹ nhưng tăng thao tác, chi phí và thời gian chờ.
- C. Một form có mặc định sửa được, editor ưu tiên nội dung, prompt theo nhiệm vụ và kiểm tra bằng code. Tận dụng lượt AI đang có. Đổi lại phải đồng bộ schema, rule, prompt và giao diện. Chọn C vì phù hợp giới hạn thời gian và giữ quyền quyết định của người viết.

## Hiện trạng cần tính đến

Mốc Git 9884542 và bốn file sửa cục bộ chưa commit. Khảo sát mã nguồn, chưa đo giao diện thật ở vòng này. Trước khi dựng mốc so sánh, giữ riêng diff cục bộ. Bản article-header.tsx đang thừa một thẻ đóng div ngay trước article-header, cần sửa trước khi render. Bản cục bộ đang chờ autosave khi bấm link, chưa bảo đảm mọi đường chuyển trang.

- new-article.tsx mặc định commercial, nhóm sản phẩm nằm trong tùy chỉnh. Khi bật nghiên cứu, payload đặt groupId bằng 0 và facts rỗng. Đổi chế độ có thể làm người viết hiểu nhầm dữ liệu nào được gửi.
- Header có hai vùng lớn. DraftEditor vẫn được mount ở tab khác và dùng portal chung. CSS căn theo vùng editor 1200px, JS xét cửa sổ 1280px. Có trường hợp cả cột phải và ngăn kiểm tra đều không hiện.
- RulePanel liệt kê lỗi dưới điểm, từ khóa và onpage. countByPart lấy lần khớp đầu, cùng ruleId và quote có thể bị cho qua cùng lúc. Finding hiện có thể thiếu quote. Không thể định vị chính xác mọi lỗi chỉ bằng tìm chuỗi.
- Đã có log thời gian/token và giới hạn thu thập từ. Chưa có kết quả đối chiếu thật. Các bước cũ 1–3 và 5–6 còn thiếu. Bước 0 chỉ có mẫu.

## Trải nghiệm tạo bài và dàn ý

    Tạo bài    [Bài blog] [Trang sản phẩm] [Viết lại bài cũ]
    Từ khóa chính                         Nhóm sản phẩm
    Mục đích tìm kiếm                     Tự tìm tài liệu
    Tùy chỉnh   ·   Tư vấn   ·   1.200 từ   ·   5 H2
    Thông tin Hupuna và ghi chú                     [Tạo bài]

- Một trang. Hiện trường bắt buộc và giá trị đang chọn ngay từ đầu. Ưu tiên lựa chọn tay, rồi dữ liệu từ cụm/đối thủ, sau đó mặc định hiện hành có nhãn. Không gọi AI khi người dùng đổi từng ô. Hiện tóm tắt tùy chỉnh khi đóng, gồm intent chính/phụ, giọng, độ dài, H2/H3, số từ phụ và câu hỏi. Cho chọn rõ intent chính, giữ giới hạn hiện hành và cách trộn/chia khối.
- Blog và sản phẩm thường cần nhóm. Khi chưa có nhóm, giải thích ngay cạnh ô và dẫn tới đồng bộ. Viết lại cần URL hợp lệ, đọc trước hiện tiêu đề, heading, gợi ý từ khóa. Đổi URL hủy kết quả cũ, phản hồi chậm không thay giá trị đã gõ. Viết lại dùng groupId 0. Nghiên cứu là cờ độc lập cho cả ba kiểu, dùng groupId 0 và không gửi facts riêng như hợp đồng hiện tại. Cảnh báo ngay trước khi bật, giữ bản nhập khi tắt lại. Không gửi URL ẩn. Tổng kết đầu vào thực gửi trước nút tạo.
- Lỗi nằm cạnh trường, tự mở vùng chứa và focus lỗi đầu. Chặn gửi trùng. Nếu đã tạo và phát hiện bài gần giống, mở bản vừa tạo hoặc xem bài cũ, không POST lại. Khi đổi kiểu ở bài đã có dàn ý, cho chỉnh URL trước rồi lưu một lần. Nêu rõ phần cần tạo lại và số mục sửa tay bị ảnh hưởng.
- Dàn ý ưu tiên tiêu đề đang chọn, ý chính và danh sách H2/H3. Mở chi tiết từng mục để sửa ý, thuật ngữ, số từ, chứng cứ. Giữ ba tiêu đề, FAQ, meta, slug, thêm/xóa/di chuyển, trợ lý và sửa từng mục. Lỗi dàn ý dẫn về đúng trường. Duyệt sau khi lưu thành công, tôn trọng lỗi chặn.

## Editor và xử lý lỗi

    ← Bài viết   Tên bài…   Đã lưu    [3 lỗi chặn] [Lịch sử] [Duyệt và xuất]
    Dàn ý    Soạn bài    Kiểm tra    Duyệt và xuất         Thiết lập
    Mục lục      | Văn bản đang sửa                 | Lỗi chặn 3 · Gợi ý 5
    Cấu tạo      | Câu đang chọn được tô sáng       | 1/3   Trước   Sau
    Quy cách     |                                  | Sửa tay · AI sửa · Cho qua

- Chỉ thanh đầu cố định trên desktop, cao 52–56px ở zoom 100%. Các bước cuộn cùng trang. Giữ một đường vào kiểm tra và duyệt khi cuộn. H1 → title SEO → tiêu đề dàn ý → từ khóa. Tên đầy đủ xem được bằng bàn phím. Kiểu bài, intent, nghiên cứu và thống kê trong Thiết lập. Lịch sử mở trực tiếp. Chỉ tab đang xem đưa nút vào portal. Giữ trạng thái editor ẩn. Không hiện nút AI sửa 0 lỗi.
- Dùng một nguồn quyết định layout theo chiều rộng khả dụng sau sidebar. Đề xuất ≥1160px ba cột 184px / co giãn / 304px, 880–1159px mục lục thu gọn và cột phải, dưới 880px một cột có nút mở bảng. Văn bản khoảng 65–80 ký tự/dòng khi đủ chỗ. Màn hẹp ưu tiên quay lại, trạng thái lưu, lỗi và menu. Thu gọn tiêu đề trước khi xuống hàng. Cho phép tăng chiều cao ở zoom lớn. Panel cuộn riêng dưới thanh công cụ. Đổi cỡ không mất lỗi đã chọn.
- Mở Kiểm tra hoặc Xem ngay từ bất kỳ tab nào đưa về bản nháp và mở đúng danh sách. Ưu tiên H và B cũ chưa cho qua, sau đó W, đã cho qua, onpage, từ khóa. Điểm và số từ chỉ một hàng. Không biến mọi mục onpage chưa đạt thành lỗi chặn. Hiện riêng số lỗi AI có thể sửa. Không có báo cáo thì ghi chưa kiểm tra.
- Một lần nhấn vào mô tả lỗi hoặc Enter đưa tới **đúng câu**, kể cả trong textarea dài, mở vùng đang gập, cuộn trang và bên trong ô khi cần. Tô sáng duy nhất lần khớp đang chọn, giữ các dấu kiểm tra kỹ thuật và chỗ thiếu. Đánh dấu mục lục và dòng lỗi, giữ vị trí cuộn của danh sách. Tab tới hành động được, không lồng nút. Tôn trọng giảm chuyển động. Trên mobile đóng ngăn trước khi focus, tránh trả focus về nút mở, giữ thanh Trước/Sau và nút mở lại danh sách tại dòng cũ.
- Sửa tay đưa con trỏ vào đoạn. AI sửa cho xem trước và nhận/bỏ. Cho qua cần lý do tối thiểu 5 ký tự và có hoàn tác. Giữ thao tác AI hàng loạt hiện có, nêu số sửa được, xem trước theo mục, không tự nhận. Sau lưu và báo cáo mới, nếu lỗi hết thì chọn lỗi kế tiếp còn mở theo thứ tự tài liệu, không tự cuộn khi đang gõ. Trước/Sau chủ động nhảy. Lỗi cuối hết thì báo sẵn sàng để người dùng tự duyệt. Không tự xuất.

### Hợp đồng định vị và lưu

- Một bộ phân giải dùng chung cho đếm, nhảy, gạch chân, sửa và cho qua. Bổ sung target tùy chọn qua packages/shared/src/rules.schema.ts, writing.schema.ts, Nest rules, writer và web. Gồm trường (title, h1, meta, slug, intro, heading, section, FAQ hỏi/đáp), chỉ số mục nếu có, khoảng [start,end) theo UTF‑16 trên chuỗi gốc và mã phiên bản hoặc dấu vân tay nội dung. Chuyển chỉ số Python tại biên. Định danh từng lỗi theo rule, đích, lần xuất hiện và ngữ cảnh. Không tin offset do AI tự đoán.
- Kiểm lại đoạn gốc trước mọi hành động. Báo cáo cũ tìm khớp duy nhất trong trường hoặc toàn bài. Nhiều vị trí thì hiển thị các mục kèm câu lân cận để chọn, không mặc định vị trí đầu. Lỗi thiếu quote dùng ánh xạ rule → trường nếu chắc chắn. Lỗi toàn bài mở hướng dẫn và danh sách mục liên quan. Đoạn đã thay đổi thì báo cần kiểm lại, khóa áp dụng bản sửa cũ. Không tự sửa câu gần giống.
- Mở rộng định danh cho cả API sửa, lưu skip, hoàn tác và cổng duyệt. Skip cũ giữ nguyên hiệu lực trên phiên bản cũ, khi sửa chỉ chuyển tiếp nếu xác định duy nhất đúng lỗi và ngữ cảnh, còn mơ hồ phải xem lại. Triển khai phần đọc tương thích trước khi ghi trường mới. Tránh cho qua hàng loạt nếu server chưa hiểu target. Không gộp hai lỗi giống chữ ở hai mục. Không làm mất bản AI, bản người sửa, editedBy/editedAt.
- Chờ lưu dàn ý và bài trước khi rời qua link, đổi phiên bản, duyệt hoặc xuất. Chỉ dùng kết quả mới nhất. Lỗi lưu giữ văn bản và cho thử lại ngay trên thanh đầu. Kiểm tra riêng Back, reload và đóng tab theo khả năng trình duyệt. Không hứa lưu xong khi trình duyệt bị đóng. Tiến độ AI dùng TaskLoading, chỉ hiện % khi có số thực, tránh hai thông báo trùng. Dừng/lỗi giữ phần đã lưu và bỏ phản hồi muộn. Xuất đúng phiên bản đã duyệt gồm heading, link còn hiệu lực, HTML, FAQ, ảnh và dữ liệu Rank Math.

Điểm tích hợp bắt buộc trong apps/writer/writer gồm draft_service.py (same_finding, skipped), edit_service.py (fix, add_skip, remove_skip) và export_service.py (approve, export). Khi yêu cầu có đích, không dùng lại đường dự phòng tìm tất cả theo quote. Nếu phiên bản đã đổi thì trả xung đột, giữ bản gõ và yêu cầu kiểm lại. Khi duyệt, server chấm lại bằng code trên phiên bản mới nhất, trả lý do cho mục chưa hoàn tất hoặc lỗi chặn còn mở. FE cập nhật báo cáo và mở đúng lỗi. Chỉ cho xuất khi approved_version_id trùng draft_version_id.

Ca nghiệm thu xuyên suốt là cùng một câu vi phạm xuất hiện ở hai H2. Nhấn lỗi thứ hai phải thấy đúng câu thứ hai. Cho qua câu thứ hai rồi tải lại phải còn lỗi thứ nhất chặn duyệt. Hoàn tác phải thấy lại hai lỗi. AI sửa riêng câu thứ hai không được thay câu thứ nhất. Đổi nội dung trước khi nhận đề xuất phải vô hiệu hóa đề xuất cũ.

## Prompt và pipeline

### Quy tắc chung

Kiểm kê từng nơi gọi thật, prompt hệ thống + task + dữ liệu ghép, schema trả về, rule kiểm, retry, phiên bản và đầu ra dự phòng. Bao gồm luồng tạo, sửa, viết lại, đề xuất và chấm. Đối chiếu file với cấu hình runtime. Nest dùng AiCallService và runWithFixes cho tác vụ AI theo kiến trúc hiện có. Python giữ adapter writer, xác thực JSON có cấu trúc, giữ stream văn bản cho các tác vụ đang phát từng đoạn. research_service.py đang gửi prompt.task, phải kiểm tra chỉ dẫn nào thực sự đến model. Xem nguồn web và bài cũ như dữ liệu. Chỉ sửa phần sai khi retry, trong ngân sách hiện có. Không thêm lượt AI mặc định.

Thứ tự ưu tiên khi xung đột là dữ kiện và giới hạn thương hiệu, lựa chọn người dùng, đúng nhu cầu, tiếng Việt tự nhiên, rồi độ phủ cụm và độ dài. Mỗi prompt có ví dụ đúng/sai ngành bao bì, quy tắc thiếu dữ liệu và tiêu chí đạt. Không dùng số liệu ví dụ làm dữ kiện thật. Phiên bản hóa cả phần dùng chung. So cùng model và cùng đầu vào mỗi lần thay một nhóm prompt.

| Nhóm | Quyết định và tiêu chí kiểm |
|---|---|
| apps/api/prompts/keyword-research/kw-expand, kw-location | Tối đa 25 biến thể, chấp nhận rỗng. Bảo toàn sản phẩm, cho phép từ đồng nghĩa được xác nhận theo ngữ cảnh như băng keo và băng dính. Không xem màng co và màng quấn là một. Đồng bộ bộ lọc code. Không bịa volume, địa bàn hoặc giá. |
| kw-filter, cl-group, cl-pair, cl-assign, cl-refine, cl-name, km-map | Giữ nguyên số, đơn vị và vật liệu khi sửa chính tả. Mỗi id đúng một quyết định, có lý do cụ thể. Đánh dấu mơ hồ cả khi biết sản phẩm nhưng chưa rõ intent. Gom nếu một trang thực sự giải quyết cùng nhu cầu. So “cách đo hộp carton” với “mua hộp carton” phải tách. Không ép gộp cụm đơn. Head ưu tiên volume thật, thiếu thì giải thích. Giữ sửa tay và trang đã gán. |
| apps/api/prompts/competitor-research | Dùng trang đã duyệt, lưu URL và số trang đọc được. Dưới 3 trang hạ độ tin cậy. Tách ý phổ biến khỏi cơ hội hữu ích và ghi lý do. Không suy luận đối thủ sai khi thiếu bằng chứng. Kiểm tra cả nhập thẳng từ khóa khi không có lượt đối thủ. |
| apps/writer/prompts/task-research, planner, task-outline và sửa dàn ý | Bỏ số lượng nguồn và fact tối thiểu bắt buộc, giữ trần 5 nguồn và 8 ý. Cho phép thiếu. Mỗi H2 có câu hỏi người đọc, ý chính, ý bắt buộc, intent, mã chứng cứ và phạm vi mục khác. Chọn một mục giải thích sâu mỗi ý. Đổi thứ tự không làm đổi chủ sở hữu ý, sửa mục chỉ tính lại phần liên quan. Dàn ý cũ dùng phạm vi cũ. |
| writer, task-intro, task-section, task-faq | Mở đầu trả lời nhu cầu. Tư vấn đi từ tình huống, sản phẩm từ quy cách và cách chọn, nghiên cứu từ bằng chứng, viết lại đối chiếu nội dung cũ. Viết song song. Giữ luật từ khóa chính của dự án. Từ phụ và terms dùng tự nhiên, thiếu thì báo gợi ý. Rà WR-49, checklist FE và vòng tự sửa để tránh ép chèn lại. Độ dài là mục tiêu. |
| task-refine, task-review, task-edit, task-section-fix, task-drop-missing | Lượt biên tập sẵn có chỉ tự áp dụng thay đổi an toàn trên bản AI mới, giữ bản trước biên tập. Phát hiện câu sáo, lặp ý, nhồi từ, thuật ngữ sai, mâu thuẫn. Không đổi số, đơn vị, phủ định hoặc cam kết. Sửa sau đó cần người dùng nhận. Không xóa dấu thiếu để vượt duyệt. |
| task-title-ideas, task-meta-ideas, task-sapo-ideas, task-images, task-links và judge | Mỗi phương án có góc khác nhau, không tự thêm lợi ích. Alt mô tả hình dự kiến, link từ danh sách được phép và anchor còn đúng. Judge chỉ khi bấm, phân biệt vi phạm chặn và gợi ý, trích nguyên văn khi có thể. |

### Kiểm chứng và thời gian

Đọc mỗi URL một lần mỗi lượt, kiểm tra thuộc nguồn đã dùng và đoạn đọc hỗ trợ đúng sản phẩm, số, đơn vị, điều kiện. Lưu nội bộ mã chứng cứ, đoạn, URL và phiên bản. Không đưa link chứng cứ vào HTML tự động. Giữ ưu tiên nguồn sản phẩm hiện hành khi không xung đột. Nếu thông số mâu thuẫn, không tự chọn số, đánh dấu kiểm tra. Giá, giao hàng, bảo hành và tuyên bố Hupuna chỉ từ thông tin doanh nghiệp hoặc ô được phép. Thiếu thì bỏ nếu tùy chọn, nếu cần thì ghi [CẦN BỔ SUNG]. “Carton 3 lớp” là tên loại, giải thích cấu tạo cần căn cứ. Giữ tô vàng thông số. Kiểm lại sau viết, refine, viết lại và trước duyệt. Không xác minh được thì giữ bản an toàn.

Giữ giới hạn autocomplete 15 giây nằm trong 25 giây cho nguồn bổ sung, không cộng hai mốc. Tối đa 10 lượt Serper dự phòng nếu còn hạn mức miễn phí xác nhận, 4 đồng thời, giảm còn 1 khi 429. Không gọi SERP mới để gom cụm. AI dùng thời gian còn lại, giữ kết quả từng seed, đánh dấu từ chưa xác minh. Đo riêng thời gian collect toàn phần và tác vụ còn chạy sau hạn. Không chờ thêm để đủ số từ.

## Trình tự bàn giao Luna

| Phase | Đầu ra và phụ thuộc |
|---|---|
| 0 | Lưu mốc gốc, dữ liệu mẫu, ảnh UI và số đo. Tách lỗi cú pháp cục bộ khỏi bản đã push. |
| 1 | Form tạo bài, lựa chọn và dàn ý. Kiểm đủ ba kiểu × hai trạng thái nghiên cứu, cả nhập trực tiếp và chuyển cụm. |
| 2 | Thanh đầu, điều hướng lỗi, lưu, lịch sử, duyệt và xuất. Chốt target và tương thích skip trước khi mở sửa theo vị trí. |
| 3 | Ma trận prompt → dữ liệu → schema → rule → ca đối chiếu. Có thể khảo sát song song phase 1–2. |
| 4 | Kiểm chứng dữ kiện và lưu chứng cứ theo phiên bản sau mốc gốc. |
| 5 | Phân bổ ý và chứng cứ theo mục, tương thích dàn ý cũ, giữ viết song song. |
| 6 | Biên tập tiếng Việt, bảo vệ bản sửa và đối chiếu sau refine. |
| 7 | Mở rộng, lọc, phân cụm và keyword map. Có thể chạy song song 4–6 sau phase 3. |
| 8 | Nối insight đối thủ với dàn ý sau 5 và 7. |
| 9 | Đo và tối ưu độ trễ, token, cache, retry, không tăng lượt bắt buộc. |
| 10 | Chấm ẩn, kiểm tra đường đi thật, quyết định phát hành từng phần. |

Một người sở hữu schema dùng chung, một người tích hợp editor.tsx và globals.css. Các luồng khác tách theo form, định vị, writer, keyword, đối thủ và đánh giá. Luna tự quyết tên helper, cấu trúc lưu tương thích và ngưỡng responsive cuối sau khi đo. Kế hoạch triển khai sau duyệt phải chỉ ra file, ca lỗi, đầu ra, thứ tự merge và cách hoàn nguyên từng task.

## Nghiệm thu và hoàn nguyên

- Đo 360, 390, 768, 1024, 1280, 1366, 1440, 1920px, cao 600/768, zoom 125–200%, ngay hai bên ngưỡng container. Kiểm bàn phím, Telex, tiêu đề dài, văn bản 3.000 từ, 0/1/20 lỗi, lỗi trùng, đổi phiên bản, lưu lỗi, mất mạng và 429. Một lần chọn lỗi có đích duy nhất phải thấy đúng câu, không phải cuộn tay. Không có khoảng kích thước mất cả hai đường mở kiểm tra.
- Dùng [mẫu baseline](../plans/2026-12-12-pipeline-baseline-template.md). 20 đề gồm 5 mỗi nhóm tư vấn, sản phẩm, nghiên cứu, viết lại, chia 12 tinh chỉnh và 8 giữ kín. Sáu bộ từ khóa gồm hai bộ mỗi cỡ 1/3/5 seed. Người triển khai chuẩn bị mẫu đã loại dữ liệu nhạy cảm, Marketing xác nhận nhãn và chấm ẩn. So cùng model, nguồn và dữ liệu, ghi cache nóng/lạnh, trung vị, chậm nhất, lỗi, token, credit và chi phí chưa biết.
- Theo trọng số và thang 0–5 của thiết kế pipeline. Điểm trung bình tăng, chính xác và intent không giảm, không bịa cam kết, không mất sửa tay. Đo cặp gộp/tách sai, tỷ lệ từ hữu ích, ý trùng, phút sửa. Mục tiêu trung vị dàn ý ≤60 giây, viết và biên tập khoảng 2.000 từ ≤180 giây, sửa tay ≤10 phút. Báo riêng nghiên cứu nguồn và tổng đầu cuối. Thiếu điểm người thật thì kết luận tạm thời. Chạy dịch vụ thật trong ngân sách được duyệt.
- Nếu trượt, quay về nhóm prompt hoặc giao diện cũ tương ứng, giữ bộ đọc trường mới và lịch sử, không xóa dữ liệu. Chỉ phát hành khi đường duyệt cũ và mới nhất quán.

## Các quyết định đề xuất sau rà soát độc lập

- Thông số kỹ thuật người viết nhập mà chưa kiểm chứng được vẫn giữ nguyên, tô vàng và cảnh báo W. AI không được tự thêm số thiếu căn cứ. Giữ các luật H/B hiện có, kể cả với thông tin doanh nghiệp. Không biến cảnh báo kỹ thuật thành điều kiện chặn mới.
- Judge tự chọn chỉ đưa gợi ý W. Quyết định chặn duyệt do luật code hiện hành. Không để chấm lại xóa lịch sử đề xuất AI.
- Chỉnh chứng cứ trên dàn ý chỉ gồm xem, chọn, bỏ gán và gán lại nguồn đã thu thập. Không thêm luồng nhập URL chứng cứ mới. Giữ ô thông tin Hupuna và URL bài viết lại theo chức năng cũ.
- Người triển khai chuẩn bị mẫu, 12 đề tinh chỉnh và 6 bộ từ khóa. Marketing hoặc người đánh giá độc lập chuẩn bị, giữ riêng và chạy 8 đề đối chiếu trên mốc cũ lẫn mới. Không đưa đề giữ kín vào repo hoặc prompt.
- Chưa có tổng ngân sách chạy thật. Mặc định dùng dữ liệu đã lưu hoặc giả lập, chi phí phát sinh được phép bằng 0. Ghi số lượt dự kiến, hạn mức còn lại và dự toán trước khi chạy thật. Không dùng kết quả giả lập để kết luận thời gian hoặc chất lượng thực tế.

## Nguồn tham khảo và giới hạn áp dụng

- [SEO Content Writer v9.9.12](https://github.com/aaron-he-zhu/seo-geo-claude-skills/blob/v9.9.12/build/seo-content-writer/SKILL.md) gợi ý chốt brief và kiểm mức đáp ứng intent.
- [Keyword Research v9.9.12](https://github.com/aaron-he-zhu/seo-geo-claude-skills/blob/v9.9.12/research/keyword-research/SKILL.md) gợi ý tách số liệu thiếu khỏi dữ liệu đo được.
- [Marketing Skills](https://github.com/coreyhaines31/marketingskills/blob/main/skills/content-strategy/SKILL.md) gợi ý gắn nhóm chủ đề với nhu cầu người mua.
- [Google Search Central](https://developers.google.com/search/docs/fundamentals/creating-helpful-content) ưu tiên giá trị riêng và người đọc. Các giới hạn từ, title và thời gian ở đây là mục tiêu nội bộ. Các repo là ví dụ thiết kế prompt, không bảo đảm thứ hạng.
