# Quy Trình, Checklist & Bộ Prompt Viết SEO Hiện Đại (Chắt Lọc & Chuẩn Hóa)

> Tài liệu này tổng hợp và chắt lọc từ 4 bộ tài liệu gốc (*ChatGPT Prompts for SEO*, *Bộ Prompt Nghiên cứu từ khóa & Dàn ý SEO*, *AI Resume cho SEO*, và *Hệ thống Content Checklist MISA*), đồng thời **loại bỏ các kỹ thuật SEO cũ đã lỗi thời** và **cập nhật theo chuẩn SEO hiện đại** (Google Helpful Content, Semantic SEO, E-E-A-T, Information Gain & tối ưu AI Search / GEO).

---

## 1. Cần loại bỏ gì từ tài liệu cũ? (Chống tụt hạng & phạt SEO)

Trước khi áp dụng, cần loại bỏ hoặc điều chỉnh các thói quen cũ vẫn còn nằm trong tài liệu gốc:

| Thói quen cũ trong tài liệu gốc | Vấn đề hiện nay | Cách làm chuẩn hiện nay |
|---|---|---|
| Hỏi AI về **Search Volume** & **điểm cạnh tranh** | AI không có dữ liệu tìm kiếm thực, sẽ **bịa số liệu (hallucination)**. | Dùng AI để gợi ý biến thể, Intent, Entity. Volume & độ khó lấy từ **Keyword Planner, SERP API, Ahrefs/Semrush**. |
| Ép **mật độ từ khóa 2–5%**, bắt buộc có từ khóa ở **150 ký tự đầu của mọi đoạn** và **mọi thẻ Heading** | Gây nhồi nhét từ khóa (*Keyword Stuffing*), câu văn máy móc, giảm điểm chất lượng bài viết. | Viết tự nhiên cho người đọc. Đặt từ khóa chính ở Title/H1, mở bài, 1–2 H2 quan trọng, kết bài; dùng **từ khóa ngữ nghĩa (Semantic) & thực thể (Entities)** xuyên suốt bài. |
| **Meta Description dài tối đa 320 ký tự** | Quá dài, Google cắt xén chỉ hiển thị khoảng 150–160 ký tự (mobile ~120 ký tự). | Giới hạn **120–160 ký tự** (tối ưu nhất **140–155 ký tự**), đưa lợi ích + từ khóa chính lên đầu. |
| **Thẻ Alt viết dạng slug không dấu** (VD: `xay-dung-doi-ngu-ban-hang`) | Sai mục đích của Alt text; đây là quy chuẩn đặt **tên file ảnh**, không phải Alt. | Tên file: `xay-dung-doi-ngu-ban-hang.webp`. Thẻ Alt: tiếng Việt có dấu, mô tả tự nhiên nội dung ảnh. |
| Ảnh bắt buộc định dạng **JPG** | Nặng hơn chuẩn web mới, ảnh hưởng tốc độ tải trang (Core Web Vitals / LCP). | Ưu tiên **WebP** (hoặc AVIF), nén dung lượng dưới 100–150KB nhưng vẫn sắc nét. |
| Ép cứng **độ dài > 1.000 từ** cho mọi bài | Viết dài dòng, lan man làm tăng tỷ lệ thoát nếu chủ đề chỉ cần trả lời nhanh. | Bám **Search Intent** và mặt bằng **Top 5 SERP** (có bài 700 từ đủ ý, có bài chuyên sâu cần 2.000+ từ). |
| Chèn **6 anchor text kiểu clickbait** | Giảm độ tin cậy, không tốt cho trải nghiệm đọc và cấu trúc liên kết nội bộ. | Dùng anchor text **mô tả rõ nội dung trang đích**, tự nhiên theo ngữ cảnh. |
| Phân cụm từ khóa chỉ bằng **suy đoán của AI** | Dễ gộp sai hoặc tách sai dẫn đến ăn thịt từ khóa (*Cannibalization*). | Lấy **SERP Overlap** (số URL trùng nhau trên Top 10 Google) làm chuẩn; chỉ dùng AI để lọc liên quan trước và xử lý vùng mập mờ. |

---

## 2. Tư duy viết SEO hiện đại (4 trụ cột bắt buộc)

Mọi bài viết SEO hiện nay muốn vừa **lên Top Google**, vừa **được AI (Google AI Overviews, ChatGPT, Perplexity) trích dẫn**, vừa **ra chuyển đổi (lead/đơn hàng)** cần đảm bảo 4 yếu tố:

1. **Đúng Search Intent (Ý định tìm kiếm)**:
   - *Informational (Thông tin)*: Giải đáp nhanh, rõ, có hướng dẫn/quy trình từng bước.
   - *Commercial (So sánh/Đánh giá)*: Bảng so sánh, ưu/nhược điểm khách quan, tiêu chí chọn mua, review thực tế.
   - *Transactional (Mua hàng/Báo giá)*: Thông số kỹ thuật, bảng giá/chính sách rõ ràng, USP, cam kết bảo hành, CTA trực tiếp.
2. **Information Gain (Giá trị thông tin mới)**: Không xào lại Top 10. Bài phải có ít nhất 1–2 yếu tố đối thủ chưa làm tốt: bảng thông số chuẩn từ catalog, kinh nghiệm thực chiến, lỗi thường gặp, hình ảnh thực tế, bảng so sánh trực quan, công cụ/mẫu tải về.
3. **E-E-A-T & Chống bịa đặt**: Trải nghiệm thực tế, chuyên môn rõ, nguồn đáng tin cậy. Tuyệt đối **không bịa số liệu, giá bán, chính sách giao hàng/bảo hành**.
4. **Cấu trúc Modular & Answer-First (Tối ưu cho cả người đọc lẫn AI Search)**:
   - Trả lời thẳng trọng tâm ngay **40–60 từ đầu** dưới mỗi câu hỏi/H2 quan trọng (dễ vào Featured Snippet & AI Overviews).
   - Chia đoạn ngắn (3–4 dòng), có bảng biểu, danh sách gạch đầu dòng, mục FAQ cuối bài.

---

## 3. Quy trình SEO & Content 6 Giai Đoạn (End-to-End)

```text
[1. Nghiên cứu & Lọc từ khóa]
        ↓
[2. Phân tích SERP & Đối thủ → Lập Content Brief / Dàn ý]
        ↓
[3. Viết bài SEO (Kết hợp Content Selling cho bài chuyển đổi)]
        ↓
[4. Kiểm tra On-page & Fact-check (Checklist chuẩn hóa)]
        ↓
[5. Tối ưu lại bài cũ & Xây dựng AI Resume / Link Bait (Off-page & GEO)]
        ↓
[6. Tái sử dụng đa kênh (Social / Short Video / Infographic / Lead Magnet)]
```

---

## 4. Bộ Prompt Chắt Lọc Nên Dùng Theo Từng Giai Đoạn

### Giai đoạn 1: Nghiên cứu, Lọc & Mở rộng Từ khóa

#### Prompt 1.1 — Chấm điểm độ liên quan của từ khóa (Lọc rác trước khi tra SERP)
> **Khi nào dùng:** Khi vừa gom hàng trăm từ khóa thô và cần lọc ra nhóm thật sự phục vụ sản phẩm/dịch vụ của công ty.

```text
Hãy chấm điểm độ liên quan ("relevance") từ 1 đến 5 cho danh sách từ khóa bên dưới dựa trên sản phẩm/dịch vụ cốt lõi của doanh nghiệp. Xuất kết quả dưới dạng bảng và giữ nguyên thứ tự từ khóa.

Thang điểm:
- 1 = 0% liên quan (loại bỏ hoàn toàn)
- 2 = 25% liên quan (liên quan rất xa, không ưu tiên)
- 3 = 50% liên quan (nhóm thông tin bổ trợ/phễu trên)
- 4 = 75% liên quan (nhóm giải quyết vấn đề sát sản phẩm)
- 5 = 100% liên quan (nhóm mua hàng, sản phẩm/dịch vụ trực tiếp)

Cột đầu ra: | Từ khóa | Điểm (1-5) | Lý do ngắn gọn (1 câu) |

Sản phẩm/dịch vụ cốt lõi của doanh nghiệp: [MÔ TẢ NGẮN GỌN SẢN PHẨM, QUY CÁCH, KHÁCH HÀNG MỤC TIÊU]

Danh sách từ khóa:
[DÁN DANH SÁCH TỪ KHÓA]
```

#### Prompt 1.2 — Mở rộng chủ đề ngữ nghĩa (Semantic Topics), Entities & Search Intent cho thị trường Việt Nam
> **Khi nào dùng:** Khi đã có từ khóa gốc (seed keyword) và muốn phủ rộng chủ đề (topical authority) mà không bỏ sót nhu cầu người dùng Việt.

```text
Hãy đóng vai chuyên gia SEO tại thị trường Việt Nam.
Với chủ đề chính: "[TỪ KHÓA GỐC]" và sản phẩm/dịch vụ: "[SẢN PHẨM]".

Hãy đề xuất:
1. 20 chủ đề phụ mang tính ngữ nghĩa liên quan (Semantic Topics) và các thực thể (Entities) đặc thù tại thị trường Việt Nam (quy cách, chất liệu, tiêu chuẩn, thương hiệu, địa phương, tình huống sử dụng thực tế).
2. 15 biến thể từ khóa (độ dài 3–6 từ) thể hiện các ý định tìm kiếm (Search Intent) khác nhau:
   - Thông tin (Informational)
   - So sánh / Đánh giá (Commercial)
   - Mua hàng / Báo giá (Transactional)

Trình bày dạng bảng gồm: | Từ khóa / Chủ đề | Search Intent | Giai đoạn hành trình (TOFU/MOFU/BOFU) | Góc tiếp cận đề xuất |
Lưu ý: KHÔNG tự bịa lượt tìm kiếm (search volume) hay điểm độ khó (KD).
```

#### Prompt 1.3 — Gợi ý gom cụm sơ bộ (Khi chưa có dữ liệu SERP Overlap)
> **Lưu ý:** Nếu đã có tool SERP Overlap thì ưu tiên gom theo SERP Overlap trước; chỉ dùng prompt này khi cần phác thảo nhanh hoặc nhờ AI phân xử các cụm mập mờ (trùng 4–6 URL).

```text
Từ danh sách từ khóa đã đạt điểm liên quan >= 3/5 bên dưới, hãy gom nhóm thành các cụm chủ đề (Keyword Clusters) sao cho mỗi cụm chỉ cần viết 1 bài duy nhất để tránh ăn thịt từ khóa.

Trình bày dạng bảng:
| Tên cụm | Từ khóa chính (Head Keyword) | Từ khóa phụ trong cụm | Search Intent | Dạng trang phù hợp (Blog / Trang sản phẩm / Danh mục) | Lý do gom |

Danh sách từ khóa:
[DÁN DANH SÁCH TỪ KHÓA >= 3/5]
```

---

### Giai đoạn 2: Phân tích Đối thủ & Lập Brief / Dàn ý Chuẩn SEO

#### Prompt 2.1 — Tạo Content Brief & Dàn ý chi tiết (Bản nâng cấp chuẩn SEO hiện đại)
> **Khi nào dùng:** Trước khi viết bài mới. Nên dán kèm dàn ý (H2/H3) của 3–5 đối thủ Top đầu và thông tin sản phẩm thực tế để bài có *Information Gain*.

```text
Hãy đóng vai SEO Content Strategist tại thị trường Việt Nam.
Lập bản Content Brief và Dàn ý chi tiết (KHÔNG viết toàn bộ bài) cho chủ đề:
- Từ khóa chính: "[TỪ KHÓA CHÍNH]"
- Từ khóa phụ: "[DANH SÁCH TỪ KHÓA PHỤ / PAA]"
- Sản phẩm / Dịch vụ doanh nghiệp: "[THÔNG SỐ, USP, LỢI THẾ THỰC TẾ TỪ CATALOG]"
- Dữ liệu đối thủ Top SERP (nếu có): "[DÁN HEADING H2/H3 ĐỐI THỦ]"

Yêu cầu đầu ra bằng tiếng Việt gồm 2 phần:

PHẦN 1 — CONTENT BRIEF:
1. Search Intent & Mục tiêu bài viết (thông tin hay chuyển đổi).
2. Chân dung người đọc mục tiêu & Nỗi đau (Pain Points) chính họ đang gặp.
3. Giọng văn (Tone of Voice) phù hợp.
4. Phân tích Information Gain:
   - Các ý bắt buộc phải có (đối thủ nào cũng nhắc).
   - 2–3 góc nhìn/giá trị mới giúp bài hay hơn Top hiện tại (bảng so sánh, kinh nghiệm thực tế, thông số chuẩn, lưu ý tránh sai lầm).
5. Bộ từ khóa ngữ nghĩa (Semantic Keywords) & Thực thể (Entities) cần nhắc tự nhiên trong bài.
6. Đề xuất 3 phương án Title SEO (50–60 ký tự, từ khóa chính gần đầu, kích thích click nhưng không giật tít sai sự thật) và 2 phương án Meta Description (135–155 ký tự, có từ khóa chính + CTA rõ).
7. Gợi ý hình ảnh/bảng biểu cần chèn (mô tả cụ thể ảnh cần chụp hoặc thiết kế infographic gì).

PHẦN 2 — DÀN Ý CHI TIẾT (OUTLINE):
- 1 thẻ H1 duy nhất.
- Hệ thống H2, H3 phân cấp logic, giải quyết trọn vẹn nhu cầu tìm kiếm.
- Dưới mỗi H2/H3 ghi rõ: [Ý chính cần triển khai] + [Từ khóa phụ/Entity nên lồng ghép] + [Gợi ý bảng biểu/ví dụ thực tế nếu phù hợp].
- Mục FAQ cuối bài gồm 4–5 câu hỏi thực tế từ người dùng (ưu tiên dạng câu hỏi trả lời ngắn gọn 40–60 từ để dễ lên AI Overviews).
```

---

### Giai đoạn 3: Viết bài SEO & Tối ưu Bài viết Cũ

#### Prompt 3.1 — Viết bài SEO dựa trên Dàn ý + USP thực tế (Chống văn phong AI sáo rỗng)
> **Khi nào dùng:** Khi đã duyệt xong dàn ý. Nên viết theo từng phần/nhóm H2 để giữ chất lượng cao và không bị cụt ý.

```text
Hãy viết nội dung bài chuẩn SEO tiếng Việt dựa trên Dàn ý và dữ liệu thực tế sau:
- Từ khóa chính: "[TỪ KHÓA CHÍNH]"
- Dàn ý đã duyệt: "[DÁN DÀN Ý]"
- Dữ liệu sản phẩm & USP doanh nghiệp (chỉ dùng đúng thông tin này): "[DÁN THÔNG SỐ, GIÁ, CHÍNH SÁCH, TESTIMONIAL THỰC TẾ]"
- Loại bài: [Informational / Commercial / Transactional]

Quy tắc viết BẮT BUỘC:
1. Answer-First: Với các H2 dạng câu hỏi hoặc định nghĩa, trả lời trực diện ngay trong 2–3 câu đầu tiên (40–60 từ), sau đó mới phân tích chi tiết.
2. Tự nhiên & Dễ đọc: Đoạn văn ngắn 3–4 dòng, tách ý bằng bullet hoặc bảng so sánh khi có nhiều thông số/tiêu chí. Tránh mở bài sáo rỗng kiểu "Trong thời đại công nghệ 4.0 hiện nay...", "Như chúng ta đã biết...".
3. Chống nhồi từ khóa: Chèn từ khóa chính tự nhiên ở mở bài, 1–2 H2 phù hợp và kết bài; rải đều từ khóa phụ và Semantic Entities.
4. Chống bịa đặt: TUYỆT ĐỐI không tự bịa giá, thông số kỹ thuật, tỷ lệ %, cam kết giao hàng hay bảo hành nếu không có trong dữ liệu đầu vào. Thiếu thông tin nào thì ghi rõ: [CẦN BỔ SUNG: ...].
5. Nếu là bài Commercial/Transactional: Lồng ghép tự nhiên cấu trúc thuyết phục (Nỗi đau → Hậu quả → Giải pháp → Lợi ích/USP → Bằng chứng/Cam kết → CTA rõ ràng).
6. Cuối bài có mục FAQ trả lời súc tích từng câu hỏi.
```

#### Prompt 3.2 — Tối ưu & Làm mới bài viết cũ (Content Refresh)
> **Khi nào dùng:** Khi bài đã đăng đang đứng Top 5–20 hoặc bị tụt hạng, cần bổ sung chủ đề ngữ nghĩa bị thiếu và cải thiện cấu trúc.

```text
Hãy biên tập và nâng cấp bài viết dưới đây để phủ đầy đủ chủ đề chính "[CHỦ ĐỀ / TỪ KHÓA CHÍNH]" và cải thiện khả năng xếp hạng trên Google cũng như được AI trích dẫn.

Các chủ đề ngữ nghĩa / ý còn thiếu so với đối thủ Top đầu cần bổ sung:
[LIỆT KÊ CÁC Ý THIẾU / SEMANTIC TOPICS / PAA]

Yêu cầu:
1. Giữ lại các phần nội dung tốt và thông số đúng của bài gốc.
2. Bổ sung tự nhiên các ý còn thiếu, thêm bảng tóm tắt hoặc gạch đầu dòng cho các đoạn chữ dài gây mỏi mắt.
3. Chuẩn hóa lại các đoạn trả lời trực diện (Answer-First) ở đầu các mục chính.
4. Kiểm tra và liệt kê riêng các câu đang có số liệu không rõ nguồn để biên tập viên xác minh lại.

Nội dung bài viết gốc:
[DÁN BÀI VIẾT CŨ]
```

---

### Giai đoạn 4: Tích hợp Công thức Content Selling (Cho bài SEO Bán hàng / Chuyển đổi)

Khi viết bài nhóm **Commercial / Transactional** (so sánh, báo giá, trang dịch vụ/sản phẩm, bài review bán hàng), chắt lọc 4 công thức hiệu quả nhất từ bộ *Content Selling Checklist* để lồng vào phần thân bài & đoạn chuyển đổi:

1. **PAS (Problem – Agitate – Solution)** — *Dùng tốt nhất cho mở bài & chuyển đổi nỗi đau*:
   - Nêu rõ vấn đề khách hàng gặp phải → Chỉ ra hệ quả nếu không xử lý đúng → Đưa giải pháp tối ưu từ sản phẩm/dịch vụ.
2. **FAB (Features – Advantages – Benefits)** — *Dùng tốt nhất khi viết về sản phẩm/thông số*:
   - Tính năng/Thông số (VD: thùng carton 5 lớp sóng BC) → Ưu điểm (chịu lực nén cao, chống móp góc) → Lợi ích thực tế cho khách (giảm tỷ lệ hàng hoàn vỡ khi gửi đơn xa).
3. **BAB (Before – After – Bridge)** — *Dùng tốt nhất cho Case Study / Giới thiệu giải pháp*:
   - Trước khi dùng (tốn thời gian, chi phí cao) → Sau khi dùng (tối ưu quy trình, tiết kiệm chi phí) → Cầu nối chính là sản phẩm/dịch vụ.
4. **AIDA (Attention – Interest – Desire – Action)** — *Dùng cho Landing Page / Bài khuyến mại*:
   - Tiêu đề/Hook thu hút → Nội dung đánh trúng insight → Tăng khao khát bằng ưu đãi, cam kết, bảo hành, đánh giá thật → CTA rõ hành động (nhận báo giá, đặt mẫu thử, tư vấn).

---

### Giai đoạn 5: Off-page, Link Bait & Xây dựng "AI Resume" (GEO / AI Search)

Xu hướng SEO hiện nay không chỉ tối ưu cho Google Search truyền thống mà còn tối ưu để **ChatGPT, Perplexity, Google AI Overviews** hiểu đúng và đề xuất thương hiệu của bạn (*AI Resume / GEO*).

#### Quy trình 5 bước tối ưu AI Resume cho Thương hiệu

| Bước | Hành động cốt lõi | Công cụ hỗ trợ | Chỉ số theo dõi |
|---|---|---|---|
| **1. Audit nhận diện AI** | Kiểm tra xem AI đang nói gì về thương hiệu, phát hiện thông tin sai hoặc thiếu sót. | ChatGPT, Perplexity, Google AI Overviews | Độ chính xác thông tin thương hiệu; số lỗi sai cần sửa. |
| **2. Chuẩn hóa nội dung Modular** | Xây trang Giới thiệu/Sản phẩm/FAQ rõ ràng, cài Schema Markup (`Organization`, `Product`, `FAQPage`, `Article`), củng cố E-E-A-T. | Rank Math / Schema.org, Google Rich Results Test | Tăng tỷ lệ xuất hiện trong AI Overviews & Rich Snippets. |
| **3. Phủ đề cập & Backlink uy tín** | Xuất hiện trên các bài **Listicle ("Top X...")**, báo ngành, blog uy tín, review thật từ khách hàng để "nuôi" nguồn dữ liệu AI học. | Google Search, Ahrefs/Semrush, Digital PR | Số lượng đề cập thương hiệu (Brand Mentions) & backlink chất lượng. |
| **4. Đồng bộ thực thể đa kênh** | Nhất quán tên thương hiệu, địa chỉ, thông số, USP trên Website, Google Business Profile, Facebook, YouTube, sàn TMĐT. | Google Search Console, Google Business Profile | Lưu lượng referral từ AI search & tìm kiếm thương hiệu (Branded Search). |
| **5. Theo dõi & Lặp lại** | Định kỳ test lại bộ *Synthetic Prompts* theo quý để đo thị phần hiển thị trên AI và cập nhật nội dung. | GA4 (theo dõi traffic từ `chatgpt.com`, `perplexity.ai`...) | Tăng tỷ lệ thương hiệu được AI đề xuất & cảm xúc tích cực. |

#### Prompt 5.1 — Tạo Synthetic Prompts để đo độ phủ thương hiệu trên AI (GEO Tracking)
```text
Hãy tạo 10 câu hỏi tự nhiên (synthetic prompts) bằng tiếng Việt mà người mua hàng hoặc người tìm hiểu thường gõ vào ChatGPT, Perplexity hoặc Google AI khi có nhu cầu liên quan đến từ khóa gốc: "[TỪ KHÓA / NHÓM SẢN PHẨM]".

Yêu cầu:
- Bao gồm cả câu hỏi tìm hiểu, câu hỏi so sánh và câu hỏi xin gợi ý nhà cung cấp uy tín tại Việt Nam.
- Giọng điệu tự nhiên như người dùng thật, không dùng cú pháp tìm kiếm khô cứng.
```

#### Prompt 5.2 — Tìm cơ hội xuất hiện trên các bài Listicle (Link & Brand Mention Prospects)
> **Khi nào dùng:** Chạy với AI có tính năng tìm kiếm web (hoặc kết hợp dữ liệu SERP) để tìm bài "Top đơn vị/sản phẩm..." nhằm liên hệ hợp tác đặt thương hiệu.

```text
Hãy tìm 20–30 bài viết dạng danh sách (listicle, VD: "Top X...", "Các đơn vị uy tín...") đang xếp hạng tốt cho từ khóa "[TỪ KHÓA]" tại Việt Nam để quảng bá cho "[TÊN SẢN PHẨM/THƯƠNG HIỆU]".

Kiểm tra từng bài và xuất bảng gồm các cột:
| STT | Tiêu đề bài viết | URL | Website | Đã nhắc đến [TÊN THƯƠNG HIỆU] chưa? (Có/Chưa) | Ghi chú cơ hội tiếp cận |
```

#### Prompt 5.3 — Tạo ý tưởng Link Bait (Thu hút backlink tự nhiên & chia sẻ cao)
```text
Hãy đề xuất 15 ý tưởng nội dung Link Bait (nội dung có giá trị cao khiến báo chí, blog ngành và cộng đồng muốn trích dẫn lại) cho doanh nghiệp ngành "[NGÀNH HÀNG]" tại "[THỊ TRƯỜNG / KHU VỰC]".

Chia đều theo 3 nhóm hiệu quả nhất:
1. Nhóm Dữ liệu & Thống kê: Báo cáo xu hướng, khảo sát thực tế, tổng hợp "[Con số] thống kê về [CHỦ ĐỀ] năm [NĂM]".
2. Nhóm Công cụ & Tài nguyên thực dụng: Bảng tính, máy tính quy đổi/báo giá, checklist tải về, mẫu biểu miễn phí, hướng dẫn chuyên sâu.
3. Nhóm Tâm lý học (đánh vào mong muốn cốt lõi: tiết kiệm chi phí/tăng lợi nhuận, tránh rủi ro/sai lầm, tăng hiệu suất, nâng vị thế cạnh tranh).

Với mỗi ý tưởng, nêu rõ: | Tên ý tưởng | Định dạng (Bài thống kê / Công cụ / Infographic / Ebook) | Lý do người khác muốn dẫn link |
```

---

## 5. Checklist Kiểm Tra On-page Chuẩn SEO Hiện Đại (Tương thích WordPress + Rank Math)

Sử dụng danh sách này trước khi xuất bản bài (có thể chuyển thành rule kiểm tra tự động + biên tập thủ công):

### A. Tiêu đề (Title SEO & H1) & Mô tả (Meta Description)
- [ ] **Title SEO** dài **50–60 ký tự**, chứa từ khóa chính (ưu tiên đặt gần đầu tiêu đề), không trùng bài cũ trên website.
- [ ] Tiêu đề hấp dẫn, thể hiện rõ lợi ích/con số/giá trị nhưng **khớp đúng nội dung bài** (không giật tít lừa click).
- [ ] **Meta Description** dài **120–160 ký tự** (tối ưu 140–155 ký tự), chứa từ khóa chính ở phần đầu, tóm gọn giá trị và có CTA nhẹ nhàng.
- [ ] **URL (Slug)** ngắn gọn, không dấu, gạch nối bằng `-`, chứa từ khóa chính, không quá 3 cấp thư mục, không chèn năm cố định nếu là bài evergreen.

### B. Cấu trúc Heading & Chất lượng Nội dung
- [ ] Có **đúng 1 thẻ H1** duy nhất trên trang.
- [ ] Các thẻ **H2, H3, H4** lồng đúng thứ bậc, không nhảy cóc (không đi từ H2 thẳng xuống H4).
- [ ] Nội dung **unique**, không sao chép, trả lời trọn vẹn Search Intent.
- [ ] Có **Answer-First** (trả lời thẳng trọng tâm) ở mở bài và các mục H2 câu hỏi chính.
- [ ] Từ khóa chính xuất hiện tự nhiên ở: mở bài (100 từ đầu), ít nhất 1–2 H2 phù hợp, và kết bài (không ép mật độ cứng 2–5%).
- [ ] Có lồng ghép **từ khóa phụ, Semantic Keywords & Entities** tự nhiên.
- [ ] Mỗi đoạn văn ngắn gọn (**3–4 dòng**), có bullet/bảng biểu/in đậm ý chính để dễ đọc trên điện thoại.
- [ ] **Fact-check**: Mọi thông số kỹ thuật, giá, chính sách đều khớp dữ liệu thực của công ty; có trích nguồn rõ cho số liệu bên ngoài; không có lỗi chính tả, không dùng từ cấm.
- [ ] Có **CTA điều hướng tự nhiên** tới sản phẩm, dịch vụ hoặc form tư vấn (đặc biệt ở bài Commercial/Transactional).
- [ ] Có mục **FAQ** cuối bài giải đáp các thắc mắc phổ biến (từ People Also Ask).

### C. Hình ảnh & Trải nghiệm trang
- [ ] Định dạng **WebP** (hoặc nén nhẹ < 150KB), ảnh sắc nét, không vỡ hình, không vi phạm bản quyền.
- [ ] Tên file ảnh không dấu, gạch ngang, có mô tả (VD: `hop-carton-dong-hang-5-lop.webp`).
- [ ] **Thẻ Alt** bằng tiếng Việt có dấu, mô tả đúng nội dung ảnh và chứa từ khóa tự nhiên khi phù hợp (không nhồi nhét).
- [ ] Có đủ ảnh minh họa theo độ dài bài (ảnh thực tế sản phẩm, ảnh quy trình, bảng so sánh hoặc infographic giúp tăng *Information Gain*).

### D. Liên kết & Schema Markup
- [ ] **Internal Links**: Gắn liên kết nội bộ về trang danh mục/sản phẩm liên quan và các bài cùng cụm chủ đề bằng anchor text tự nhiên, đúng ngữ cảnh.
- [ ] **External Links** (nếu cần trích dẫn): Trỏ tới nguồn uy tín, chính thống (tiêu chuẩn ngành, cơ quan chức năng, nghiên cứu gốc), mở tab mới.
- [ ] Cài đặt **Schema Markup** phù hợp trên Rank Math (`Article`, `FAQ`, `Product`, `HowTo` nếu có hướng dẫn từng bước).

---

## 6. Ma trận Tái sử dụng Nội dung Đa kênh (1 Bài SEO Pillar → Nhiều định dạng)

Chắt lọc những điểm đáng dùng nhất từ 7 bảng checklist phụ (Social, Promotion, Video, Infographic, Ebook, Guide, Podcast) để team Marketing nhân bản bài SEO mà không bị loãng quy trình:

| Định dạng nhân bản | Quy tắc vàng cần nhớ | Mục tiêu |
|---|---|---|
| **Social Post (Facebook / LinkedIn)** | • 2 dòng đầu (<15 từ) phải là **Hook** (lợi ích, câu hỏi hoặc con số).<br>• Dài 150–300 từ, ít icon rườm rà, tránh từ vi phạm chính sách.<br>• Hình ảnh đồng nhất nhận diện (tối đa 3 màu, 2 font), đúng kích thước nền tảng (1:1 hoặc 4:5). | Kéo traffic, tương tác & nhận diện thương hiệu. |
| **Short Video (TikTok / Reels / Shorts)** | • Giữ chân trong **3–5 giây đầu** (đánh thẳng nỗi đau hoặc kết quả).<br>• Tỷ lệ dọc **9:16**, dài khoảng **30–60 giây**.<br>• Có **phụ đề rõ** để xem tắt tiếng vẫn hiểu; âm thanh sạch, không tạp âm; kết thúc bằng CTA cụ thể. | Tăng độ phủ nhanh & chuyển đổi tự nhiên. |
| **Infographic** | • Tóm tắt quy trình, so sánh hoặc số liệu từ bài SEO theo nguyên tắc **nhiều hình – ít chữ**.<br>• Mỗi dòng ngắn gọn, bố cục mạch lạc, đồng nhất màu sắc thương hiệu, dễ xem trên điện thoại. | Tăng thời gian ở lại trang (Time on Page), dễ được chia sẻ & lấy backlink. |
| **Ebook / Guide (Lead Magnet)** | • Gom 5–8 bài SEO cùng chủ đề thành tài liệu PDF tải về có mục lục rõ ràng, dẫn chứng & case study thực tế.<br>• Định dạng đọc tốt trên cả máy tính và điện thoại; đặt CTA thu thập thông tin khách hàng tiềm năng. | Thu Lead chất lượng cao (MOFU/BOFU) & nâng uy tín chuyên gia (E-E-A-T). |

---

## 7. Gợi ý áp dụng nhanh vào hệ thống `tool-seo`

Nếu dùng tài liệu này để tinh chỉnh pipeline của dự án `tool-seo`:
1. **Bước 3 (Lọc từ khóa)**: Áp dụng thang điểm **Relevance 1–5** của Prompt 1.1 kết hợp catalog sản phẩm, chỉ giữ từ khóa `>= 3` đưa sang bước tra SERP để tiết kiệm chi phí API.
2. **Bước 9–10 (Phân tích đối thủ & Dàn ý)**: Áp dụng khung **Information Gain + Semantic/Entities + Answer-First** của Prompt 2.1 vào prompt sinh dàn ý.
3. **Bước 11 (Viết bài)**: Áp dụng bộ quy tắc chống bịa số liệu, viết theo từng mục gắn đúng catalog, và bật chế độ lồng ghép **PAS / FAB** khi `intent` là `commercial` hoặc `transactional`.
4. **Bước 12 (Rule Engine On-page)**: Giữ đúng bộ checklist chuẩn hiện đại ở Mục 5 (KHÔNG đưa luật mật độ 2–5% hay nhồi từ khóa mọi đoạn vào code chấm điểm).
