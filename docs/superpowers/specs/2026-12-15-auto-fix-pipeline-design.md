# Pipeline tự sửa: luật để AI sửa, không để người dùng đọc

## Mục đích

Nhận xét của Codex (15/12) trên 26 bài cho thấy các lỗi lớn nhất:

- Sai dữ kiện từ nguồn.
- Heading hứa một điều nhưng không có dữ liệu để trả lời.
- Lặp ý ngay trong một mục.
- Câu viết ra chỉ để có chỗ gắn link.
- FAQ trả lời vòng vo, định nghĩa vòng tròn.
- Dàn ý của mọi bài cùng một khung.
- Sai chính tả ở heading.

Người dùng muốn ứng dụng bắt họ thao tác ít nhất có thể. Hiện chỉ lỗi mức H được AI tự sửa. Toàn bộ cảnh báo mức W (5 đến 8 cái mỗi bài) chỉ hiện ra để người dùng tự đọc. Người dùng chốt ba điều:

- Luật dùng để AI tự sửa.
- Người dùng chỉ thấy những gì AI không tự quyết được.
- Chỗ `[CẦN BỔ SUNG]` thì bấm vào, dán thông tin, AI viết lại câu. Thông tin dán vào được ghi thêm vào ô "Thông tin của Hupuna" của bài.

Chỉ sửa pipeline, không sửa lại các bài đã viết.

## Mục tiêu

1. Dàn ý: chấm luật xong, AI tự sửa một lượt các lỗi mức H và nhóm lỗi W được chỉ định, rồi mới lưu cho người dùng.
2. Bài viết: lượt biên tập nhận thêm các cảnh báo W về giọng và dữ kiện làm "việc phải sửa", rồi chấm lại.
3. Lỗi chính tả hay gặp và số liệu vô lý được xử lý không cần người dùng.
4. Người dùng chỉ thấy:
   - lỗi chặn còn sót;
   - `[CẦN BỔ SUNG]`;
   - câu có thông số được tô vàng;
   - một dòng "AI đã tự sửa N chỗ", bấm vào mới xem chi tiết.
5. Bấm vào `[CẦN BỔ SUNG]`, dán thông tin, AI viết lại đúng câu đó. Thông tin được ghi vào ô thông tin Hupuna của bài; có thể điền luôn các chỗ trống giống hệt ở nơi khác.

## Không làm

- Không sửa lại bài cũ.
- Không đổi ba mức dữ kiện.
- Không thêm lượt AI rà dàn ý riêng (đã chọn cách A).
- Không thêm thư viện.

## Không được xảy ra

- AI tự sửa mà làm sai dữ kiện, xóa `[CẦN BỔ SUNG]` hay thêm cam kết. Các bộ chặn sẵn có của lượt biên tập phải giữ nguyên: `apply_edits` bỏ sửa thêm số hoặc cam kết, và `_new_blockers` giữ bản trước khi bản sửa sinh lỗi mới.
- Vòng sửa lặp vô hạn. Mỗi bước tối đa **một** lượt tự sửa.
- Người dùng mất bản AI gốc. Mỗi lượt tự sửa lưu thành một phiên bản riêng, xem lại được trong lịch sử.

## Cách đã chọn: A

Prompt dàn ý cộng luật code chấm heading "hứa mà không có dữ liệu", và lỗi đó đi vào vòng tự sửa. Cách B (thêm lượt AI rà dàn ý) và cách C (chỉ sửa prompt) không chọn.

## Thiết kế

### 1. Dữ liệu nguồn

- Sửa `apps/writer/data/knowledge/xop.md` dòng 9: "Bóng khí có đường kính 60 cm" là sai. Theo catalog web, 60 cm là **khổ cuộn**.
- Rà các file `apps/writer/data/knowledge/*.md` khác bằng cách đối chiếu tay với catalog (collection `products`); ghi các chỗ đã sửa vào báo cáo.
- Thêm luật **WR-80** (W, tự sửa): số liệu vô lý theo bảng khoảng hợp lý trong `phrases.vi.json` (khóa mới `plausibleRanges`, xem kế hoạch). Lượt biên tập thay câu đó bằng `[CẦN BỔ SUNG: <thông số>]`. Người dùng sẽ thấy chỗ trống đó và điền theo mục 5.

### 2. Dàn ý tự sửa

- **Luật mới OL-28** (W): heading hứa dữ liệu mà mục đó không có. Báo khi heading chứa từ hứa và "Cần bổ sung" (`needsData`) của chính mục đó nhắc cùng loại dữ liệu.
  - Từ hứa: kích thước, cỡ, size, bảng, giá, báo giá, chi phí, địa chỉ, ở đâu, top, thông số, quy cách.
  - Ví dụ: heading "Kích thước hộp phổ biến" kèm needsData "bảng kích thước hộp" thì báo.
- **Prompt `task-outline.md`:** mỗi heading phải trả lời được bằng dữ liệu đang có. Thiếu dữ liệu thì đổi heading sang câu hỏi trả lời được, không giữ lời hứa.
- **`OutlineService.generate`:** sau `_check`, nếu có lỗi tự sửa được thì chạy **một** lượt `outline-fix` (prompt sẵn có), chấm lại, rồi lưu. Lỗi tự sửa được gồm lỗi mức H sửa được và các W thuộc danh sách `AUTO_FIX_OUTLINE = {"OL-28"}`.
  - Bản AI gốc lưu trước với ghi chú "AI lập dàn ý".
  - Bản sửa lưu sau với ghi chú "AI tự sửa dàn ý: N lỗi".
  - Bản sửa sinh thêm lỗi H thì giữ bản gốc.
- **Khung đa dạng:** prompt dàn ý nhận danh sách heading H2 của tối đa 3 bài gần nhất cùng `group_id` (khác bài hiện tại, có dàn ý). Thêm yêu cầu: không dùng lại cùng thứ tự khung (là gì, so sánh, cách chọn, lỗi, checklist); chọn khung theo ý định và dữ liệu của bài này.
- **Chính tả:** áp `clean_voice` (bảng thay có thêm các lỗi chính tả) lên titles, meta và heading của dàn ý do AI tạo, trước khi chấm.

### 3. Bài viết tự sửa

- `DraftService._refine` nhận thêm `findings`: các W trong `AUTO_FIX_DRAFT` có `quote`, nằm trong report ngay sau khi viết. Chúng được gửi trong thẻ `<loi>` kèm hướng dẫn trong `task-refine.md`.
  - `AUTO_FIX_DRAFT` = {WR-08, WR-10, WR-14, WR-34, WR-35, WR-41, WR-44, WR-45, WR-48, WR-65, WR-73, WR-74, WR-75, WR-76, WR-77, WR-78, WR-80, WR-81}.
- Tối đa sửa tăng từ 12 lên 20. Bộ chặn an toàn giữ nguyên.
- `task-refine.md`:
  - `lap_y` bắt cả lặp **trong cùng một mục**;
  - sửa đúng các lỗi trong `<loi>`;
  - WR-80 thì thay cả câu chứa số đó bằng câu giữ ý, số đổi thành `[CẦN BỔ SUNG: …]`;
  - WR-65 thì thay bớt từ khóa chính bằng tên ngắn.
- **Luật mới WR-81** (W, tự sửa), định nghĩa vòng tròn: câu dạng "<từ khóa chính> là …" trong đó 70% trở lên số từ của từ khóa lặp lại trong 12 từ sau chữ "là", và câu không có số hay tên riêng nào khác.
- **Bỏ yêu cầu dẫn link khi viết:** xóa dòng "Trang đích đã chọn cho mục này" khỏi `section_packet` và đoạn hướng dẫn link trong `task-section.md`. Bước gợi ý link tự động (đã có) lấy anchor từ câu chữ sẵn có.
- **FAQ (`task-faq.md`):** câu đầu trả lời thẳng. Không bao giờ nói "chưa đủ căn cứ", "dữ liệu chưa đủ"; nếu không trả lời được thì trả lời phần chắc chắn và nêu điều kiện chọn. Không định nghĩa lại từ khóa.
- **Ghi nhận việc tự sửa:** sau lượt biên tập, lưu vào content của phiên bản cuối trường `autoFixed: {"count": N, "ruleIds": [...], "kinds": {...}}`. N là số finding W hoặc H của lần chấm đầu không còn ở lần chấm sau, so theo (ruleId, quote). Dàn ý cũng có `autoFixed` tương tự.

### 4. Giao diện kiểm tra (`rule-panel.tsx` và nơi dùng)

- Mặc định chỉ hiện: lỗi chặn (H) còn lại; số `[CẦN BỔ SUNG]`; số câu tô vàng.
- Một dòng "AI đã tự sửa N chỗ" (từ `autoFixed`), bấm để xem danh sách các luật đã sửa.
- Các W còn lại gộp vào một mục đóng sẵn "Gợi ý thêm (M)", không đỏ, không đếm vào phần cần làm.
- Nút "Chấm kỹ (AI)" giữ nguyên.

### 5. Điền `[CẦN BỔ SUNG]` bằng AI

- Bấm vào chỗ trống (nút trong `Marks` của `draft-section.tsx`, đang gọi `window.prompt`) thì mở ô nhập tại chỗ, gồm một textarea, nút "Điền" và nút "Hủy". Không dùng hộp thoại trình duyệt.
- Bấm "Điền" làm hai việc:
  1. Ghi thêm vào facts của bài qua `PUT writing/articles/{id}/facts` một dòng `- <nội dung trong ngoặc>: <thông tin dán>`, nối vào cuối facts hiện có, không trùng dòng.
  2. Gọi `POST draft/ai-edit` với `action: "fill"`, `selection` là câu chứa chỗ trống, `instruction` là thông tin dán. Writer viết lại đúng câu đó, thay chỗ trống bằng thông tin một cách tự nhiên, không thêm gì khác. Đề xuất hiện ở khung trước và sau như "AI sửa" hiện có, người dùng Nhận hoặc Bỏ.
- Nhận xong, nếu còn chỗ trống **giống hệt chữ** ở mục khác thì hiện "Còn K chỗ giống vậy. Điền luôn?". Đồng ý thì chạy lần lượt từng chỗ, mỗi chỗ một đề xuất.
- Prompt cho action `fill` đặt trong `apps/writer/prompts/task-edit.md` hoặc file mới `task-fill.md`. Quy định: chỉ dùng thông tin dán, không thêm số, cam kết hay tính từ khen.

## Kiểm chứng

- Mọi test của writer, API (rules), shared và web (writing) qua.
- Test mới cho OL-28, WR-80, WR-81, vòng tự sửa dàn ý, `findings` vào `_refine`, `autoFixed`, action `fill`, UI rule-panel và ô điền.
- Viết thử 1 bài ("túi giấy đựng quà tết") sau khi xong. Cần người dùng đồng ý vì tốn lượt AI. Kiểm tra: cột kiểm tra chỉ còn các mục ở §4; số cảnh báo W còn lại ít hơn bài 40.

## Để người làm tự quyết

- Tên hàm phụ, cách tách câu chứa chỗ trống ở phía web.
- Bổ sung thêm từ hứa và khoảng số hợp lý, miễn không trái mục "Không được xảy ra".
