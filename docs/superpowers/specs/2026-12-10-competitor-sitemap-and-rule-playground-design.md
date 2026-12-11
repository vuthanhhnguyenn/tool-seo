# Nghiên cứu đối thủ theo Sitemap, lọc rác tiếng Việt và Trợ lý kiểm thử Rule

Ngày 2026-12-10. Tổng hợp các thiết kế đã triển khai cho module `competitor-research`, trang quản lý `/rules`, đồng bộ giao diện `/research` và tách `Title SEO`/`H1` ở `/writing`. Nối tiếp [competitor-research-spec.md](../../competitor-research-spec.md).

## Vì sao

Trong quá trình dùng thực tế với các từ khóa ngành bao bì Hupuna (`hộp carton nắp đối`, `hộp giấy đựng đồ ăn`, `túi chống sốc`, `màng PE`), phát sinh 4 vấn đề lớn:

1. **Luồng cũ chỉ crawl URL rời trên SERP**, chưa soi theo đúng quy trình SEO thực tế: tìm website đối thủ trực tiếp → đọc `sitemap.xml` để gom toàn bộ trang con (blog, danh mục, sản phẩm) viết về chủ đề đó → trích từ khóa và khoảng trống nội dung (Content Gap) so với Hupuna.
2. **Dữ liệu đối thủ dễ dính rác và lệch chủ đề**:
   - Popup/modal ẩn trên web đối thủ (`Đăng nhập tài khoản`, `Khôi phục mật khẩu`) bị quét thành `H2`.
   - Slug không dấu tiếng Việt trên blog tổng hợp gây nhầm đồng âm (`ket-hop` ↔ `hộp`, `giay-the-thao` ↔ `giấy`, `bi-do` ↔ `đồ`).
   - Tên công ty/thương hiệu đối thủ (`Thành Tâm`, `LefoBox`, bài `Top 10 công ty…`) lọt vào từ khóa đề xuất.
   - SERP thưa trả ít kết quả hoặc chỉ ra sàn TMĐT/điện máy (`shopee.vn`, `dienmayxanh.com`) bị đưa nhầm vào quét sitemap.
3. **Trang quản lý Rule (`/rules`) chưa có chỗ kiểm thử trực quan**: khi sửa mô tả rule, từ cấm hoặc ngưỡng rule, người vận hành không thể chat thử đoạn văn để xem rule thật có bắt đúng hay bị lọt lưới/bắt nhầm không.
4. **Một số điểm chưa gọn ở giao diện & viết bài**: thẻ Brief dài chiếm 1 trang, `Title SEO` bị dùng chung với `H1`, giao diện `/research` chưa đồng bộ phong cách gọn kiểu Keyword Explorer.

## Mục tiêu

- Quét đối thủ theo cấu trúc **Website đối thủ (Top 5 trực tiếp) → `sitemap.xml` → Trang con liên quan → Từ khóa đề xuất & Hupuna Content Gap**.
- Chế độ soi **Domain (Sitemap miễn phí)** không phụ thuộc DataForSEO trả phí.
- Tự động nối chuỗi: **SERP + Sitemap → Crawl trang con → Phân loại & hậu kiểm có dấu → Trích từ khóa → Đánh giá đa AI → Dàn ý tham khảo** chỉ với 1 lần bấm.
- Chặn sạch rác UI/modal, thương hiệu đối thủ, sàn TMĐT/chuỗi điện máy và bài lệch chủ đề do nhầm dấu tiếng Việt.
- Có **Trợ lý kiểm thử Rule** dạng chat + **Auto Stress-Test (5 mẫu)** chạy trên Rule Engine thật ở chế độ sandbox (không ghi bẩn thống kê/audit).

## Thay đổi chính

### 1. Luồng Domain → Sitemap → Trang con (`apps/api/src/modules/competitor-research/`)

- **Schema & lưu trữ** (`packages/shared/src/competitor.schema.ts`, `db/collections.ts`, `competitor.repo.ts`):
  - Thêm collection `competitor_domains` (`CompetitorDomainSchema`), trường `source` (`serp` | `sitemap` | `internal_link`), `sitemapBucket`, `lastmod`, `relevanceScore` trên `CompetitorPageSchema`, và `hupunaCoverage` (`HupunaCoverageSchema`) trên ứng viên từ khóa.
  - Nâng `MAX_COMPETITOR_URLS_PER_RUN` lên `60`.
- **Khám phá Sitemap** (`sitemap-explorer.service.ts`):
  - `pickDirectCompetitorDomains`: chọn tối đa 5 website đối thủ trực tiếp; **loại tuyệt đối** sàn TMĐT, mạng xã hội, báo lớn, chuỗi bán lẻ điện máy và `hupuna.com` (không fallback về sàn TMĐT khi `direct.length === 0`).
  - Đọc `robots.txt` → `sitemap.xml` / `<sitemapindex>` (kể cả `.xml.gz`) → fallback lấy link nội bộ cùng domain nếu sitemap bị chặn.
  - Lọc URL slug thông minh: khử các cụm đồng âm tiếng Việt dễ nhầm (`kết hợp`, `giày thể thao`, `bí đỏ`…), yêu cầu khớp danh từ chính đứng đầu + cụm bigram hoặc ≥ 60% từ cốt lõi; giữ tối đa 30 trang con/domain và chọn crawl sâu tối đa 7 trang cân bằng giữa blog/danh mục/sản phẩm.
- **Bổ sung SERP khi thưa đối thủ** (`serp-discovery.service.ts`):
  - Nếu SERP gốc trả về ít hơn 3 website đối thủ trực tiếp, tự động chạy thêm 1 truy vấn mở rộng (`"<từ khóa> giá sỉ"` hoặc `"<từ khóa> nhà sản xuất"`) và chỉ gộp các domain đối thủ trực tiếp.
- **Hậu kiểm có dấu sau crawl** (`page-classifier.ts`, `competitor.processor.ts`):
  - `isCrawledPageTopicMismatch`: sau khi crawl đọc được `<title>` và `<h1>` có dấu tiếng Việt thật, đối chiếu nguyên dấu với từ khóa gốc; tự động loại các trang con `sitemap`/`internal_link` lệch chủ đề và cập nhật lại số đếm của domain.
- **Hupuna Content Gap & Volume miễn phí** (`candidate.service.ts`):
  - Đối chiếu từng ứng viên với `CatalogService.posts()` để gắn nhãn *Cơ hội mới* / *Hupuna đã có bài*.
  - Lấy search volume miễn phí qua `KeywordToolClient` + `VolumeStore` dùng chung với Nghiên cứu từ khóa.
- **Chế độ Domain miễn phí & thêm domain thủ công** (`competitor.controller.ts`, `competitor-domains-tree.tsx`):
  - Chế độ `Domain (Sitemap miễn phí)` quét trực tiếp sitemap của domain được nhập, không tốn phí DataForSEO.
  - Hỗ trợ `POST /competitors/runs/:id/domains` để thêm domain đối thủ bất kỳ vào lượt đang chạy.
- **Tự động nối chuỗi đa AI & ổn định Groq** (`competitor.processor.ts`, `multi-ai-review.service.ts`):
  - Tự xếp hàng `enqueueAutoReview` sau khi trích từ khóa xong.
  - Tăng `maxOutputTokens` từ `2200 → 3200` và tự retry 1 lần (`temperature: 0.2`) khi provider lỗi `SCHEMA`/`EMPTY`.

### 2. Lọc rác crawler & từ khóa đề xuất (`page-fetcher.service.ts`, `candidate-extractor.ts`, `candidate.service.ts`)

- **Chặn heading ngoài nội dung chính** (`page-fetcher.service.ts`): loại `<form>`, `<dialog>`, `<nav>`, `<aside>`, `<footer>`, `<header>`, `<script>`, `<style>`, `<noscript>`, `<template>` trước khi tách `H1/H2/H3`; ưu tiên quét trong `<article>`/`<main>`.
- **Bộ lọc 4 lớp** (`candidate-extractor.ts`, `vn-location.ts`, `lsi-extractor.ts`):
  1. `UI_BOILERPLATE_RE`: chặn các heading giao diện web (đăng nhập, khôi phục mật khẩu, giỏ hàng, sản phẩm đã xem, chính sách, bình luận…).
  2. `buildTopicTokens`: yêu cầu `title/H1/H2/H3` crawl từ web đối thủ có liên quan chủ đề từ khóa gốc (có nhóm đồng nghĩa ngành bao bì như `hộp ↔ thùng ↔ carton`, `keo ↔ dính`, `pe ↔ chít`).
  3. `isThirdPartyBrandPhrase`: chặn domain/URL, pháp nhân (`TNHH`, `CTCP`…), danh sách đối thủ cấu hình ở `/rules`, slug thương hiệu trích từ domain đối thủ, tên CamelCase và bài `Top 10 công ty…`.
  4. `detectUnrequestedLocation` + **Rule `CO-07`** (`vn-location.ts`, `rules/review.rules.ts`, `rule-registry.ts`, `rule-playground.service.ts`): phủ 63 tỉnh/thành và các quận/huyện lớn; bỏ qua URL doorway quận/huyện ở sitemap, chặn từ khóa đề xuất + LSI gắn địa điểm cục bộ (trừ khi từ khóa gốc chủ động yêu cầu địa điểm đó), đồng thời chặn AI duyệt (`fit`) qua rule `CO-07` mức `B` (hiện và kiểm thử được trực tiếp trên `/rules`).
- **Chống thổi điểm 1 domain & tự dọn rác cũ**: giới hạn điểm lặp URL trong cùng 1 domain ở `rankScore`; `deleteStaleUneditedCandidates` tự xóa ứng viên rác cũ (chưa bị chỉnh tay/nhập tay) khi bấm *Trích xuất lại từ khóa ứng viên*.

### 3. Trợ lý kiểm thử Rule — Hybrid Playground Chat (`/rules`)

- **Cơ chế Hybrid không đoán bừa** (`apps/api/src/core/rules/management/rule-playground.service.ts`, `apps/api/src/core/rules/engine/runner.ts`):
  - Bổ sung tùy chọn `{ recordExecution?: boolean }` cho `runRules` để chạy **sandbox** hoàn toàn, không ghi bẩn bảng thống kê hay Audit Log.
  - Khi người dùng gửi đoạn văn/tiêu đề, **Rule Engine thật chạy trước** theo đúng cấu hình và từ điển hiện hành; sau đó AI mới nhận kết quả vi phạm thật để giải thích, chỉ ra điểm dễ lọt lưới/bắt nhầm và gợi ý tối ưu rule (`prompts/rules/playground-chat.md`).
  - **Auto Stress-Test (5 mẫu tự động)** (`prompts/rules/playground-stress-test.md`): AI sinh 5 ca kiểm thử (rõ ràng vi phạm, lách tinh vi, biên dễ bắt nhầm, câu sạch) rồi chạy qua Rule Engine thật và chấm khớp/lệch từng ca.
- **API & Giao diện**:
  - Endpoint `POST /rules/manage/playground/chat` và `POST /rules/manage/playground/stress-test` (`rule-management.controller.ts`), timeout proxy `60s`.
  - Component [rule-playground-chat.tsx](../../../apps/web/src/app/rules/_components/rule-playground-chat.tsx) gắn làm tab thứ 5 trong `/rules` kèm nút *Kiểm thử* mở nhanh trên từng dòng rule.

### 4. Tách `Title SEO` / `H1` và tối ưu giao diện (`/writing`, `/research`)

- **Tách riêng `h1`** (`packages/shared/src/writing.schema.ts`, `rules.schema.ts`, `apps/writer/writer/models.py`, `parts.py`, `export_service.py`, `apps/web/src/app/writing/[id]/`):
  - `title` phục vụ thẻ `<title>` SEO (hiển thị Google), `h1` phục vụ tiêu đề hiển thị trên bài viết; kiểm tra độ dài và xuất HTML tách bạch 2 trường.
- **Giao diện gọn hơn**:
  - Thu gọn [brief-card.tsx](../../../apps/web/src/app/writing/[id]/_components/brief-card.tsx) dạng `<details>` mở/đóng kèm chip ngang.
  - Đồng bộ [runs.tsx](../../../apps/web/src/app/research/_components/runs.tsx) theo bố cục thanh nhập tag-chip + lịch sử gọn kiểu Keyword Explorer.

## Kiểm tra sau khi làm

- `npm test --workspace=@seo/api -- competitor-research rule-registry rule-playground`: kiểm thử sitemap, đồng âm tiếng Việt, chặn sàn TMĐT, bổ sung SERP thưa, lọc UI/modal, lọc thương hiệu đối thủ, lọc địa điểm cục bộ & rule `CO-07`, hậu kiểm tiêu đề có dấu và playground sandbox.
- `npm test --workspace=@seo/api -- rule-playground`: kiểm thử chat sandbox không ghi log và Auto Stress-Test.
- `npm run typecheck` trên toàn bộ `@seo/shared`, `@seo/api`, `@seo/web`.
