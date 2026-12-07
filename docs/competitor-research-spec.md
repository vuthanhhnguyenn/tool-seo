# Tài liệu Thiết kế & Đặc tả Module Nghiên cứu Đối thủ (`competitor-research`)

Tài liệu đặc tả kỹ thuật cho module **Nghiên cứu đối thủ & Duyệt từ khóa** trong dự án **Tool SEO (Hupuna)**, đáp ứng checklist Bước 1 & Bước 2 (Danh sách chức năng, Công nghệ, Thiết kế Database chi tiết từng trường, và Hợp đồng API).

---

## 1. Phạm vi chức năng & Công nghệ áp dụng

### 1.1. Danh sách chức năng chính
1. **Khởi tạo lượt nghiên cứu (`competitor_runs`):**
   - Từ cụm từ khóa của module Keyword Research (`POST /competitors/runs`).
   - Nhập trực tiếp **Từ khóa (SERP)** hoặc **Domain đối thủ (DataForSEO)** (`POST /competitors/runs/direct`).
2. **Thu thập SERP & Crawl trang đối thủ:**
   - Lấy tối đa 20 kết quả SERP Google Việt Nam (qua Serper, có cache theo từ khóa), lọc domain công ty, tự động crawl song song (concurrency 6), trích xuất `title`, `metaDescription`, `h1`, `h2/h3`, `schemaTypes`, `wordCount`, `contentExcerpt`.
   - Kiểm tra an toàn mạng (chặn SSRF/private IP, tôn trọng `robots.txt`).
3. **Phân tích từ khóa theo Domain đối thủ:**
   - Gọi DataForSEO Ranked Keywords để lấy danh sách từ khóa đối thủ đang lên top kèm `searchVolume`, `rankGroup`, `url`.
4. **Phân loại trang đối thủ (`PageKind` & `Intent`):**
   - Phân loại từng URL bằng rule-based (8 loại trang: `product`, `category`, `marketplace`, `news_blog`, `forum_ugc`, `corporate_home`, `irrelevant`, `unknown`), dùng AI phân loại bổ sung cho các trang mập mờ, cho phép người dùng chỉnh sửa/ghi đè qua `Editable<T>`.
5. **Trích xuất & nhập từ khóa ứng viên (`competitor_keyword_candidates`):**
   - Trích xuất từ SERP/Heading/Title/DataForSEO, gộp trùng, lọc nhiễu, gắn bằng chứng nguồn (`evidence`) và chỉ số (`metrics`).
   - Cho phép nhập thêm từ khóa từ bên ngoài (`POST /competitors/runs/:id/candidates/manual`).
6. **Đánh giá song song bởi nhiều AI độc lập (Multi-AI Review) & Chấm đồng thuận:**
   - Ước tính chi phí trước khi chạy (`GET /review-estimate`), bắt buộc xác nhận `confirmCost: true`.
   - Gọi song song các nhà cung cấp AI đã cấu hình (`claude`, `gemini`, `groq`, `openrouter`), mỗi batch 6 từ khóa, lưu riêng từng lượt gọi và phiếu đánh giá, tính điểm đồng thuận 0–100 minh bạch.
7. **Duyệt từ khóa & Handoff sang bước Viết bài:**
   - Sửa từng từ khóa (`PATCH /candidates/:id`) hoặc duyệt/loại hàng loạt (`POST /candidates/bulk-decision`).
   - Xuất hợp đồng từ khóa đã duyệt (`GET /runs/:id/approved-keywords`).
8. **Gợi ý Dàn ý tham khảo (`reference-outline`):**
   - Tổng hợp 2–3 phương án dàn ý theo loại trang (`blog`, `product_page`, `category_page`), kèm 3 tiêu đề SEO, `metaDescription`, `slug`, H1 và cấu trúc H2/H3.
   - Kiểm tra tự động theo Rule Engine dùng chung của phần Viết bài (`OL-01/03/04/12/13/15/17/19`) và Rule riêng của module Đối thủ (`PF-*`, `TY-02`, `G-*`, `CO-*`).

### 1.2. Công nghệ áp dụng
| Tầng | Công nghệ | Lý do lựa chọn |
|---|---|---|
| Backend API | NestJS 11 + TypeScript | Cấu trúc module rõ ràng, DI chuẩn, dễ viết unit/integration/E2E test. |
| Frontend UI | Next.js 16 (App Router) + Tailwind CSS | Đồng bộ monorepo, hỗ trợ giao diện 5 tab responsive (mobile/tablet/desktop). |
| Shared Contract | `@seo/shared` (Zod v4) | Dùng chung schema validate runtime giữa BE và FE, tránh lệch kiểu dữ liệu. |
| Database | MongoDB Atlas (`mongodb` driver) | Phù hợp dữ liệu lồng nhau (`Editable<T>`, `evidence[]`, `outline` JSON), đồng bộ toàn team trên Atlas. |
| Job Queue | Redis + BullMQ | Chạy bất đồng bộ các tác vụ lâu (SERP, crawl 20 trang, DataForSEO, Multi-AI, tạo dàn ý) không nghẽn HTTP. |
| Search & AI | Serper, DataForSEO, Claude/Gemini/Groq/OpenRouter | Multi-AI độc lập giúp giảm thiên lệch 1 model, có cơ chế fallback và retry. |

---

## 2. Thiết kế Cơ sở dữ liệu (MongoDB Atlas)

Toàn bộ schema và index được khai báo tập trung tại `apps/api/src/modules/competitor-research/db/collections.ts` và tự động đồng bộ index khi khởi động ứng dụng (`ensureIndexes(db, COMPETITOR_INDEXES)`).

### Nguyên tắc chống chồng chéo dữ liệu
- **Một nguồn sự thật duy nhất (Single Source of Truth):** Mỗi thực thể (`run`, `page`, `section`, `classification`, `candidate`, `review_round`, `review_call`, `candidate_review`, `reference_outline`) có collection riêng, liên kết chặt qua `runId` / `pageId` / `candidateId` / `roundId`.
- **Không nhân đôi bảng cho dữ liệu người dùng sửa:** Các trường AI gợi ý mà người dùng có thể sửa đều dùng chung cấu trúc `Editable<T> = { ai, aiReason, edited, editedBy, editedAt }`, giữ nguyên giá trị gốc của AI và truy vết được người sửa + thời điểm sửa.
- **Ràng buộc chống trùng lặp bằng Unique Index:** `(runId, url)` trên `competitor_pages`, `(runId, normalizedKey)` trên `competitor_keyword_candidates`, `(runId, keyword, url)` trên `competitor_domain_keywords`, `(pageId)` trên `competitor_page_classifications`.

### 2.1. `competitor_runs` — Phiên nghiên cứu đối thủ
| Trường | Kiểu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `_id` | `number` | PK (auto-increment) | Mã định danh lượt chạy. |
| `clusterId` | `number \| null` | Index | ID cụm từ khóa nếu tạo từ Keyword Research (`null` nếu nhập trực tiếp). |
| `researchMode` | `'keyword' \| 'domain'` | Required | Chế độ nghiên cứu: theo từ khóa SERP hay theo domain DataForSEO. |
| `clusterName` | `string` | Required | Tên cụm / tên hiển thị của lượt chạy. |
| `intent` | `Intent \| null` | Nullable | Ý định tìm kiếm gốc (nếu có từ cụm). |
| `focusKeyword` | `string` | Required | Từ khóa chính hoặc domain chuẩn hóa. |
| `secondaryKeywords` | `string[]` | Required | Danh sách từ khóa phụ đi kèm. |
| `status` | `CompetitorRunStatus` | Index | Trạng thái vòng đời (`awaiting_selection`, `serp_loading`, `domain_loading`, `queued`, `crawling`, `analyzing`, `done`, `failed`). |
| `selectedUrls` | `string[]` | Required | Danh sách URL đối thủ được chọn để phân tích. |
| `notes` | `string[]` | Required | Ghi chú cảnh báo hệ thống (crawl lỗi, fallback rule, AI timeout...). |
| `error` | `string \| null` | Nullable | Thông báo lỗi cuối cùng nếu `status = failed`. |
| `startedBy` | `string` | Required | Email/tài khoản người tạo lượt chạy. |
| `createdAt` | `string` (ISO) | Index desc | Thời điểm tạo. |
| `updatedAt` | `string` (ISO) | Required | Thời điểm cập nhật gần nhất. |

### 2.2. `competitor_domain_keywords` — Từ khóa đang lên top của Domain (DataForSEO)
| Trường | Kiểu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `_id` | `number` | PK | Mã bản ghi. |
| `runId` | `number` | FK → `competitor_runs`, Index | Lượt chạy sở hữu. |
| `keyword` | `string` | Index, Unique cùng `(runId, url)` | Từ khóa domain đối thủ đang xếp hạng. |
| `rankGroup` | `number` | Required | Thứ hạng nhóm trên Google. |
| `rankAbsolute` | `number \| null` | Nullable | Thứ hạng tuyệt đối trên SERP. |
| `searchVolume` | `number \| null` | Nullable | Lượng tìm kiếm trung bình tháng. |
| `url` | `string` | Unique cùng `(runId, keyword)` | URL đối thủ đang xếp hạng cho từ khóa. |
| `title` | `string \| null` | Nullable | Tiêu đề trang trên SERP. |
| `provider` | `'dataforseo'` | Required | Nguồn dữ liệu. |
| `locationName` | `string` | Required | Khu vực tìm kiếm (mặc định Vietnam). |
| `languageName` | `string` | Required | Ngôn ngữ (mặc định Vietnamese). |
| `fetchedAt` | `string` (ISO) | Required | Thời điểm lấy dữ liệu. |

### 2.3. `competitor_pages` — Danh sách trang đối thủ (SERP & Crawl)
| Trường | Kiểu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `_id` | `number` | PK | Mã trang. |
| `runId` | `number` | FK → `competitor_runs`, Index | Lượt chạy sở hữu. |
| `url` | `string` | Unique cùng `(runId)` | URL đầy đủ của trang đối thủ. |
| `domain` | `string` | Index | Tên miền của trang. |
| `title` | `string \| null` | Nullable | Tiêu đề HTML / SERP. |
| `metaDescription` | `string \| null` | Nullable | Thẻ meta description khi crawl. |
| `snippet` | `string \| null` | Nullable | Đoạn mô tả hiển thị trên SERP. |
| `position` | `number \| null` | Nullable | Vị trí trên Google SERP (1..20). |
| `h1` | `string \| null` | Nullable | Nội dung thẻ H1 của trang. |
| `pageType` | `CompetitorPageType` | Required | Phân loại cơ bản lúc crawl (`blog`, `product`, `category`, `marketplace`, `other`, `unknown`). |
| `httpStatus` | `number \| null` | Nullable | Mã HTTP khi crawl. |
| `wordCount` | `number \| null` | Nullable | Số từ nội dung chính của trang. |
| `contentExcerpt` | `string \| null` | Nullable | Đoạn trích nội dung chính phục vụ phân loại & trích từ khóa. |
| `schemaTypes` | `string[] \| null` | Nullable | Các loại JSON-LD Schema.org phát hiện trên trang. |
| `crawlError` | `string \| null` | Nullable | Lý do không crawl được (timeout, 403, robots.txt...). |
| `fetchedAt` | `string \| null` | Nullable | Thời điểm crawl thành công/thất bại. |
| `createdAt` / `updatedAt` | `string` (ISO) | Required | Thời điểm tạo và cập nhật. |

### 2.4. `competitor_page_sections` — Cấu trúc Heading (H1/H2/H3) của từng trang
| Trường | Kiểu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `_id` | `number` | PK | Mã heading. |
| `pageId` | `number` | FK → `competitor_pages`, Index | Trang chứa heading. |
| `tag` | `'h1' \| 'h2' \| 'h3'` | Index | Cấp độ thẻ tiêu đề. |
| `text` | `string` | Required | Nội dung chữ của thẻ heading. |
| `position` | `number` | Required | Thứ tự xuất hiện trên trang. |
| `createdAt` | `string` (ISO) | Required | Thời điểm lưu. |

### 2.5. `competitor_page_classifications` — Phân loại chi tiết từng URL
| Trường | Kiểu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `_id` | `number` | PK | Mã bản ghi phân loại. |
| `runId` | `number` | FK → `competitor_runs`, Index | Lượt chạy sở hữu. |
| `pageId` | `number` | FK → `competitor_pages`, Unique | Mỗi trang chỉ có đúng 1 bản ghi phân loại. |
| `kind` | `Editable<PageKind>` | Required | Loại trang (AI/rule gợi ý + người dùng ghi đè). |
| `intent` | `Editable<Intent \| null>` | Required | Ý định tìm kiếm của trang. |
| `confidence` | `number` (0..1) | Required | Độ tin cậy của kết quả phân loại. |
| `method` | `'rule' \| 'ai'` | Required | Phương pháp phân loại cuối cùng. |
| `signals` | `string[]` | Required | Các tín hiệu đã dùng để suy luận (URL, schema, heading...). |
| `ambiguous` | `boolean` | Required | Cờ đánh dấu trang mập mờ cần AI hoặc người xem lại. |
| `updatedAt` | `string` (ISO) | Required | Thời điểm cập nhật. |

### 2.6. `competitor_keyword_candidates` — Từ khóa ứng viên đề xuất
| Trường | Kiểu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `_id` | `number` | PK | Mã ứng viên. |
| `runId` | `number` | FK → `competitor_runs`, Index | Lượt chạy sở hữu. |
| `keyword` | `Editable<string>` | Required | Cụm từ khóa đề xuất (người dùng có thể sửa câu chữ). |
| `normalizedKey` | `string` | Unique cùng `(runId)` | Khóa chuẩn hóa không dấu để chống trùng lặp trong cùng run. |
| `variants` | `string[]` | Required | Các biến thể đã gộp vào ứng viên này. |
| `evidence` | `CandidateEvidence[]` | Required | Danh sách bằng chứng nguồn (`serp_title`, `page_h2`, `dataforseo`, `manual`...). |
| `metrics` | `CandidateMetric[]` | Required | Chỉ số từ DataForSEO hoặc người dùng nhập (`volume`, `rank`...). |
| `intentHint` | `Intent \| null` | Nullable | Gợi ý intent ban đầu từ rule. |
| `intent` | `Editable<Intent \| null>` | Required | Intent chốt (AI đồng thuận / người dùng sửa). |
| `contentType` | `Editable<ContentType \| null>` | Required | Dạng bài phù hợp (`blog`, `product_page`, `category_page`, `none`). |
| `decision` | `Editable<CandidateDecision>` | Required | Quyết định duyệt (`pending`, `approved`, `rejected`). |
| `consensus` | `Consensus \| null` | Nullable | Điểm đồng thuận 0–100, nhãn (`nen_viet`/`can_nhac`/`loai`), số phiếu AI. |
| `createdAt` / `updatedAt` | `string` (ISO) | Required | Thời điểm tạo và cập nhật. |

### 2.7. `competitor_review_rounds`, `competitor_review_calls`, `competitor_candidate_reviews` — Lịch sử đánh giá Multi-AI
- **`competitor_review_rounds`**: Lưu từng đợt chạy Multi-AI (`_id`, `runId`, `status`, `providers[]`, `candidateCount`, `plannedCalls`, `error`, `startedBy`, `createdAt`, `finishedAt`).
- **`competitor_review_calls`**: Lưu nhật ký từng batch gọi tới từng nhà cung cấp AI (`_id`, `roundId`, `provider`, `model`, `batch`, `status`, `validItems`, `invalidItems`, `error`, `promptVersion`, `startedAt`, `finishedAt`).
- **`competitor_candidate_reviews`**: Lưu phiếu chấm độc lập của từng AI cho từng từ khóa (`_id`, `candidateId`, `roundId`, `provider`, `model`, `verdict`, `productFit`, `businessFit`, `intent`, `contentType`, `reason`, `evidenceIds[]`, `createdAt`). Unique theo `(roundId, candidateId, provider)`.

### 2.8. `competitor_reference_outlines` — Dàn ý tham khảo theo Rule Viết bài
| Trường | Kiểu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `_id` | `number` | PK | Mã bản ghi dàn ý. |
| `runId` | `number` | FK → `competitor_runs`, Unique | Mỗi run lưu bản dàn ý tham khảo mới nhất. |
| `roundId` | `number \| null` | Nullable | ID đợt Multi-AI làm đầu vào (nếu có). |
| `outline` | `ReferenceOutlinePayload` | Required | Danh sách phương án dàn ý (`options[]`: 3 tiêu đề, `metaDescription`, `slug`, H1, H2/H3, `ruleReport`). |
| `model` | `string` | Required | Model AI đã sinh dàn ý. |
| `promptVersion` | `string` | Required | Phiên bản prompt sử dụng. |
| `createdAt` / `updatedAt` | `string` (ISO) | Required | Thời điểm tạo và cập nhật. |

### 2.9. `competitor_comparisons` & `competitor_insights` (phân tích so sánh & tương thích ngược)
- **`competitor_comparisons`**: Lưu kết quả so sánh chủ đề & content gap bằng rule-based (`_id`, `runId` Unique, `result`, `method`, `computedAt`).
- **`competitor_insights`**: Lưu AI insight phiên bản đầu (`_id`, `runId` Unique, `ai`, `aiReason`, `edited`, `editedBy`, `editedAt`, `promptVersion`, `model`, `createdAt`, `updatedAt`) — giữ để tương thích ngược với route `/insights` và `/handoff`.

---

## 3. Hợp đồng API (API Spec — Prefix `/competitors`)

Tất cả endpoint đều yêu cầu xác thực (JWT / `x-api-key`) theo chuẩn `core/auth`. Input/Output được kiểm tra chặt bằng Zod schema trong `packages/shared/src/competitor.schema.ts`.

### 3.1. Quản lý lượt chạy (Runs) & Thu thập dữ liệu
| Method | Endpoint | Input (Body / Query) | Response (200/201) | Lỗi chính |
|---|---|---|---|---|
| `POST` | `/competitors/runs` | `{ clusterId, selectedUrls: [] }` | `CompetitorRunDto` | `400`, `502` |
| `POST` | `/competitors/runs/direct` | `{ mode: 'keyword' \| 'domain', query }` | `CompetitorRunDto` | `400` |
| `GET` | `/competitors/runs` | `?limit=20&offset=0` | `{ items: CompetitorRunDto[], total, limit, offset }` | `400` |
| `GET` | `/competitors/runs/:id` | — | `CompetitorRunDto` | `404` |
| `POST` | `/competitors/runs/:id/serp` | — | `{ jobId, runId }` | `400`, `404`, `409` |
| `POST` | `/competitors/runs/:id/domain-keywords` | — | `{ jobId }` | `400`, `404`, `409` |
| `POST` | `/competitors/runs/:id/select` | `{ urls: string[] }` | `{ run, jobId }` | `400`, `404`, `409` |
| `POST` | `/competitors/runs/:id/rerun` | `{ confirm: boolean }` | `CompetitorRunDto` | `404`, `409` |

### 3.2. Workspace, Trang đối thủ & Phân loại
| Method | Endpoint | Input | Response | Lỗi chính |
|---|---|---|---|---|
| `GET` | `/competitors/runs/:id/workspace` | — | `CompetitorWorkspace` (run, pages, sections, classifications, latestRound, referenceOutline, candidateStats) | `404` |
| `GET` | `/competitors/runs/:id/serp` | — | `SerpDiscoveryItem[]` | `404` |
| `GET` | `/competitors/runs/:id/pages` | — | `CompetitorPage[]` | `404` |
| `GET` | `/competitors/runs/:id/competitors` | — | `CompetitorPage[]` (chỉ các trang đã chọn) | `404` |
| `GET` | `/competitors/runs/:id/domain-keywords` | — | `CompetitorDomainKeyword[]` | `404` |
| `PATCH` | `/competitors/pages/:pageId/classification` | `{ kind?, intent?, reset? }` | `PageClassificationDto` | `400`, `404` |

### 3.3. Từ khóa ứng viên, Multi-AI Review & Duyệt
| Method | Endpoint | Input | Response | Lỗi chính |
|---|---|---|---|---|
| `GET` | `/competitors/runs/:id/candidates` | `?decision=&label=&needsReview=&limit=&offset=` | `CandidateList` | `400`, `404` |
| `POST` | `/competitors/runs/:id/candidates/extract` | — | `{ runId, extracted }` | `404` |
| `POST` | `/competitors/runs/:id/candidates/manual` | `{ keywords: [{ keyword, volume? }], sourceNote? }` | `{ added, merged, skipped }` | `400`, `404` |
| `PATCH` | `/competitors/candidates/:id` | `{ keyword?, intent?, contentType?, decision?, reset? }` | `KeywordCandidateDto` | `400`, `404` |
| `POST` | `/competitors/runs/:id/candidates/bulk-decision` | `{ ids: number[], decision }` | `{ updated }` | `400`, `404` |
| `GET` | `/competitors/runs/:id/review-estimate` | — | `ReviewEstimate` (số provider, số call dự kiến, cảnh báo) | `404` |
| `POST` | `/competitors/runs/:id/reviews` | `{ confirmCost: true }` | `{ jobId, round }` | `400`, `404`, `409` |
| `GET` | `/competitors/runs/:id/reviews/latest` | — | `ReviewRoundDto \| null` | `404` |
| `GET` | `/competitors/runs/:id/approved-keywords` | — | `ApprovedKeywordHandoff` (chỉ từ khóa đã duyệt) | `404` |

### 3.4. Dàn ý tham khảo & Endpoint tương thích ngược
| Method | Endpoint | Input | Response | Ghi chú |
|---|---|---|---|---|
| `GET` | `/competitors/runs/:id/reference-outline` | — | `ReferenceOutlineDto \| null` | Kèm `metaDescription`, `slug`, `ruleReport`. |
| `POST` | `/competitors/runs/:id/reference-outline` | — | `{ jobId }` | Chạy bất đồng bộ qua BullMQ (`step: 'outline'`). |
| `GET/POST` | `/competitors/runs/:id/comparison` | — | `CompetitorComparison` | So sánh chủ đề & content gap. |
| `GET` | `/competitors/runs/:id/report` | — | `CompetitorReportDetail` | Báo cáo tổng hợp. |
| `GET/POST` | `/competitors/runs/:id/insights` | — | `CompetitorInsightDto` | Legacy (giữ tương thích ngược). |
| `GET` | `/competitors/runs/:id/handoff` | — | `CompetitorOutlineHandoff` | Legacy (giữ tương thích ngược). |

---

## 4. Kiểm thử & Chất lượng code

- **Unit & Integration Tests:** `apps/api/src/modules/competitor-research/*.spec.ts` và `rules/competitor-rules.spec.ts` (chạy bằng `npx --workspace=@seo/api jest --runInBand --coverage modules/competitor-research`).
- **E2E Test:** `apps/api/test/competitor-research.e2e-spec.ts` (chạy bằng `npm run test:e2e -w @seo/api`) kiểm tra luồng HTTP đầy đủ từ tạo run → thêm từ khóa ngoài → duyệt/loại → workspace → approved handoff + kiểm tra lỗi `400`/`404`.
- **Frontend Tests:** `apps/web/src/app/competitors/_components/workspace-helpers.test.ts` (chạy bằng `npm test -w @seo/web`).
