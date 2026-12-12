# Kế hoạch nâng cấp phân tích từ khóa (tool-seo + docs-seo)

Ngày 8/12/2026. Chưa sửa code, tài liệu này để duyệt trước.

## 0. Kết luận

- **tool-seo**: phần phân cụm đã theo chuẩn ngành (so SERP top 10, so với head, ngưỡng 7 / 4–6 / ≤3, chuẩn hoá URL), giữ nguyên. Chỗ yếu nằm ở dữ liệu số:
  - Chỉ có một nguồn volume (DataForSEO). Từ do Google Ads gợi ý đã tự có volume ngay ở bước thu thập. Từ lấy từ gợi ý tìm kiếm và từ AI thêm vào thì phải bấm nút mới có.
  - Chỉ lấy `search_volume`, bỏ CPC, mức cạnh tranh và 12 tháng, dù cùng một lần gọi API đã trả về những số này.
  - Chưa có độ khó. Chưa có code cho bước 5 (keyword map) và bước 6 (chấm ưu tiên).
- **docs-seo**: tìm ý từ 7 nguồn là tốt, nhưng waterfall volume **dừng ở nguồn đầu tiên có ít nhất 1 số**. Khi chỉ có Guest MCP chạy, cả lượt chạy chỉ có 5 từ có volume, các nguồn sau không được gọi. Cũng chưa có cache, nên lượt chạy nào cũng gọi lại API.
- **Không có API miễn phí nào cho volume Google đầy đủ.** Đường rẻ nhất, theo thứ tự:
  1. File CSV Keyword Planner: 0đ.
  2. Google Ads API ở mức Basic: 0đ nhưng phải chờ Google duyệt.
  3. DataForSEO: tặng $1 khi đăng ký, đủ khoảng 11 lần × 1.000 từ. Sau đó $0,09/lần (live) hoặc $0,06/lần (hàng đợi 1–3 giờ), nạp tối thiểu $50.

## 1. Nguồn volume miễn phí hoặc gần miễn phí

| Nguồn | Có volume Google? | Chi phí | Điều kiện | Biến env |
|---|---|---|---|---|
| File CSV Keyword Planner | Có, dạng khoảng (1K–10K) | 0 | Tài khoản Google Ads | (tải file lên) |
| Google Ads API `KeywordPlanIdeaService` | Có: trung bình, 12 tháng, CPC, cạnh tranh | 0 / request | Developer token **mức Basic**. Mức Explorer bị chặn keyword planning. Google đang duyệt chậm; theo một trang của Google, từ 9/2026 quyền truy cập cấp theo Google Cloud project (cần kiểm lại) | `GOOGLE_ADS_*` |
| DataForSEO Google Ads | Có (dữ liệu Google Ads) | $1 tặng, sau đó $0,09/lần, tối đa 1.000 từ | Đăng ký, không cần thẻ | `DATAFORSEO_LOGIN/PASSWORD` |
| Keyword Tool Guest MCP | Số đã cache, tối đa 5 hàng | 0; 60 lượt/giờ, 120/ngày | Không cần key | `KEYWORD_TOOL_GUEST_*` |
| Bing Webmaster `GetKeywordStats` | **Không**: lượt hiển thị Bing theo tuần (`country=vn`, `language=vi-VN`) | 0 | API key Bing Webmaster, site đã xác minh | `BING_WEBMASTER_API_KEY` (mới) |
| Google Search Console | **Không**: impressions, click, vị trí thật của site mình | 0 | Có quyền trên site | `GSC_*` |
| Google Trends API | Chỉ số tương đối theo mùa | Đang alpha | Phải xin quyền | `GOOGLE_TRENDS_API_KEY` |

Các nguồn trả phí docs-seo đã có adapter (Keyword Tool Pro, Keywords Everywhere, Semrush, SE Ranking, Ahrefs): giữ nguyên, chỉ bật khi đã chốt ngân sách.

Lưu ý:

- Bing chiếm thị phần nhỏ ở VN, nên chỉ dùng làm tín hiệu tương đối, hiển thị ở cột riêng, **không trộn vào volume**. Kiểm WSDL `ssl.bing.com/webmaster/api.svc?wsdl` trước khi code, vì tài liệu chính thức cho phương thức keyword còn sơ sài.
- GSC không phải volume, nhưng là nguồn tốt nhất cho "vị trí hiện tại", thứ bước 6 cần.

## 2. docs-seo: cấu hình và sửa luồng

### 2.1 Thêm vào `.env.example`

```dotenv
# Cách ghép nguồn volume: fill-gaps = nguồn sau chỉ lấp từ còn thiếu; first-wins = như cũ
VOLUME_WATERFALL_MODE=fill-gaps
# Số volume đã lấy được giữ lại bao nhiêu ngày, không gọi lại API
VOLUME_CACHE_TTL_DAYS=30

# Bing Webmaster (miễn phí). Lượt hiển thị Bing, tín hiệu phụ, KHÔNG phải volume Google
BING_WEBMASTER_API_KEY=
BING_WEBMASTER_COUNTRY=vn
BING_WEBMASTER_LANGUAGE=vi-VN

# Ghép impressions/vị trí GSC 28 ngày vào từ khóa trùng (dùng lại GSC_ACCESS_TOKEN)
GSC_KEYWORD_SIGNAL_ENABLED=true
```

### 2.2 Việc cần làm

1. **Waterfall lấp chỗ trống**: `multi-source-keyword-intelligence.service.ts` (vòng `for` qua `metricProviders`).
   - Sau mỗi nguồn, chỉ gửi những từ **còn thiếu số** cho nguồn kế tiếp.
   - Dừng khi đủ số hoặc hết nguồn.
   - Cập nhật ADR-009, ghi lý do: chạy first-wins cùng Guest MCP thì chỉ 5/N từ có số.
2. **Cache volume trong Mongo**: lưu theo từ khóa đã chuẩn hoá cùng `source` và `collectedAt`, giữ 30 ngày. Hiện chưa có cache, lượt nào cũng gọi lại và đốt quota Guest MCP (120 lượt/ngày).
3. **Độ tin cậy theo nguồn**: `provider-utils.ts:104` đang gán 0.9 cho mọi số. Đổi thành:

   | Nguồn | Độ tin cậy |
   |---|---|
   | Google Ads, DataForSEO, Keyword Tool Pro, Keywords Everywhere | 0.9 |
   | Semrush, SE Ranking, Ahrefs | 0.8 |
   | Guest MCP (số cache) | 0.6 |

4. **Giữ nguồn tìm ra từ**: `provider-utils.ts:102` đang ghi đè nguồn tìm ra từ bằng nguồn cho số. Tách thành 2 trường `discoverySources[]` và `metricSource`.
5. **Tải CSV Keyword Planner**: chép parser từ tool-seo (`apps/api/src/modules/keyword-research/planner-csv.ts`), đặt làm nguồn đầu tiên của waterfall.
6. **Nguồn Bing Webmaster**: thêm như một nguồn tín hiệu riêng (cột "Bing hiển thị"), không nằm trong waterfall volume.
7. **GSC trong research**: module `performance/gsc.provider.ts` đã có sẵn. Ghép impressions, click, vị trí trung bình vào từ khóa trùng.
8. **Ý định tìm kiếm**: `classifyIntent` đang đoán bằng regex trên chữ. Khi có SERP, dùng thêm loại trang top (sản phẩm, danh mục, blog, sàn TMĐT).

## 3. tool-seo: đánh giá luồng hiện tại

| Bước | Hiện tại | So với chuẩn | Kết luận |
|---|---|---|---|
| 2. Thu thập | Gợi ý Google + DDG (4 hậu tố: "", giá, mua, loại); Google Ads ideas qua DataForSEO; AI bổ sung có rule kiểm | Chuẩn thường thêm hậu tố câu hỏi và vòng chữ cái a–z | Tốt, mở rộng thêm hậu tố |
| Volume | Chỉ DataForSEO. Từ Google Ads gợi ý tự có số; từ còn lại phải bấm nút `volume/fetch`. Chỉ lưu `search_volume` | Lưu CPC, cạnh tranh, 12 tháng, nguồn, ngày lấy | **Thiếu nhiều nhất** |
| 3. Lọc | Code bỏ tên đối thủ, AI chấm theo lô, có confidence | Đúng | Giữ. `luot_tim_thap` chỉ dùng được khi đã có volume |
| 4. Phân cụm | SERP overlap top 10, so với head, AI quyết vùng 4–6 | Đúng chuẩn | Giữ |
| Ý định | AI gán dựa trên SERP: `cl-name.md` bắt nêu ít nhất 3 URL làm bằng chứng và dạng trang đứng top | Đúng chuẩn | Giữ |
| Độ khó | Chưa có | Có KD hoặc ước lượng | Tính từ SERP top 10 đã lấy |
| 5. Keyword map | **Chưa code** | Mỗi cụm gắn một trang | Cần làm (ngoài phạm vi plan này) |
| 6. Ưu tiên | **Chưa code** | Điểm = volume × giá trị × cơ hội vị trí ÷ độ khó | Cần làm |
| Mùa vụ | Chưa có | 12 tháng từ Google Ads | Dữ liệu có sẵn, chỉ cần lưu |

Lỗi nhỏ phát hiện khi đọc code:

- **Khoá cache volume lệch nhau**:
  - `collect.service.ts` (`fromAds`) ghi `i.keyword.toLowerCase()`.
  - `volume.service.ts` đọc bằng `key()`: NFC, chữ thường, gộp khoảng trắng.

  Client DataForSEO đã chuẩn hoá NFC, nên hai bên chỉ lệch ở chỗ gộp khoảng trắng. Ít khi trượt cache, nhưng vẫn nên dùng chung một hàm.
- **Cắt bớt từ không báo**: `volume.service.ts` cắt ở 1.000 từ (`slice(0, BATCH)`), từ thứ 1.001 trở đi không được hỏi và không có thông báo. Cần chia lô.

## 4. tool-seo: kế hoạch theo đợt

### Đợt 1: tận dụng dữ liệu đã trả tiền (nhỏ, giá trị cao)

1. `core/search/dataforseo.client.ts`: parse thêm `cpc`, `competition`, `competition_index`, `low_top_of_page_bid`, `high_top_of_page_bid`, `monthly_searches` (có cả ở `search_volume` lẫn `keywords_for_keywords`).
   - Tài liệu DataForSEO xác nhận có 12 tháng và mức cạnh tranh; các trường khác ứng 1-1 với `KeywordPlanHistoricalMetrics` của Google. Trước khi code, đối chiếu đúng tên trường ở mục response của trang live endpoint.
   - Mỗi tài khoản gọi tối đa 12 request/phút.
2. `core/search/volume.ts`: `VolumeAnswer` trả về object `KeywordMetrics` thay cho `number | null`. `VolumeStore` lưu cả object.
3. `packages/shared/src/keyword.schema.ts`: `KeywordSchema` thêm `metrics` (có thể null) gồm `cpc`, `competition`, `monthly[]`, `source`, `fetchedAt`. Giữ trường `volume` cũ để không vỡ UI.
4. Thống nhất khoá cache (lỗi ở mục 3).
5. `volume.service.ts`: chia lô 1.000 thay vì cắt.
6. Tự lấy volume ngay sau bước lọc khi đã có key. Vẫn giữ nút bấm tay.
7. UI `keyword-panel.tsx`: thêm cột CPC, cạnh tranh và đường 12 tháng nhỏ.

### Đợt 2: nhiều nguồn volume, lấp chỗ trống

Thứ tự hỏi:

1. File CSV Planner.
2. Cache 30 ngày.
3. DataForSEO.
4. Guest MCP (tùy chọn, tắt mặc định).

Mỗi từ ghi `metrics.source`. Từ không nguồn nào có số thì giữ `null`, không đoán (đúng quy tắc trong CLAUDE.md).

```dotenv
# Tùy chọn: Keyword Tool Guest MCP, miễn phí, tối đa 5 từ/lần, 60 lượt/giờ, chỉ lấp chỗ trống
KEYWORD_TOOL_GUEST_ENABLED=false
KEYWORD_TOOL_GUEST_MCP_URL=https://mcp.keywordtool.io/guest
# Số ngày giữ volume đã lấy
VOLUME_FRESH_DAYS=30
```

### Đợt 3: độ khó, volume cụm

1. **Độ khó ước lượng (0–100)**, tính từ top 10 đã lưu trong `serpCache`. Không tốn thêm credit. Tín hiệu:
   - số domain lớn (shopee, lazada, tiki, sendo…, danh sách cấu hình được);
   - số trang chuyên về đúng từ khóa (từ khóa có trong title);
   - site mình có mặt hay không.
2. **Volume cụm không đếm đôi**: Google Ads trả cùng một số cho nhóm biến thể gần, ví dụ "hop carton" và "hộp carton". Hiện code chưa cộng volume cụm nên chưa có lỗi. Khi làm bước 6: nếu các từ trong cụm có cùng `normKey` không dấu và cùng volume thì chỉ tính một lần.

### Đợt 4: bước 6, chấm ưu tiên

Công thức gợi ý (hệ số để trong cấu hình rule):

```
điểm = log10(volume_cụm + 10)
     × giá_trị_nhóm_sản_phẩm (1–3, cấu hình theo nhóm)
     × hệ_số_vị_trí (5–20: 1.5 | 21+ hoặc không có: 1.0 | 1–4: 0.5)
     × hệ_số_ý_định (transactional 1.3 | commercial 1.2 | informational 1.0)
     ÷ (1 + độ_khó / 50)
```

- Cụm chưa có volume: dùng điểm trung vị, gắn nhãn "chưa có lượt tìm".
- AI viết một dòng lý do cho mỗi cụm.
- Người dùng kéo thả để đổi thứ tự (đúng mô tả bước 6 trong CLAUDE.md).

### Đợt 5: sau phase 1 (cần chủ dự án đồng ý)

- GSC: CLAUDE.md đang loại nguồn này khỏi phase 1. Đây là nguồn miễn phí tốt nhất cho vị trí thật và từ khóa đã có impression.
- Lịch nội dung theo mùa từ `monthly[]`, ví dụ bao bì thường tăng trước Tết.
- Bing Webmaster làm tín hiệu phụ (như docs-seo mục 2.2.6).

## 5. Kiểm thử

- Mỗi đợt chỉ chạy test của file vừa sửa, ví dụ:
  - tool-seo: `npm test -w @seo/api -- src/core/search --maxWorkers=2`
  - docs-seo: vitest, `--maxWorkers=2`
- Cập nhật spec có sẵn: `dataforseo.client.spec.ts`, `volume.service.spec.ts`, `multi-source-keyword-intelligence.service.spec.ts` (thêm ca fill-gaps: nguồn 1 có 5 từ thì nguồn 2 nhận đúng N−5 từ).
- Không gọi API thật trong test. Dùng `fetchImpl` giả như các spec hiện có.

## Nguồn tham khảo

- Google Ads Explorer access: https://developers.google.com/ads/blog/posts/2025/10/explorer-access-is-now-available-for
- Mức truy cập Google Ads API: https://developers.google.com/google-ads/api/docs/api-policy/access-levels
- Google duyệt developer token chậm (2/2026): https://developers.google.com/ads/blog/posts/2026/02/an-update-on-google-ads-api-developer
- DataForSEO search volume live (trường trả về, giới hạn 12 request/phút): https://docs.dataforseo.com/v3/keywords_data/google_ads/search_volume/live/
- Giá DataForSEO Keyword Planner: https://dataforseo.com/keyword-planner-api
- DataForSEO dùng thử: https://dataforseo.com/help-center/how-does-your-free-unlimited-trial-work
- Bing Webmaster API: https://learn.microsoft.com/en-us/bingwebmaster/getting-started
- Bing `GetKeywordStats` (tài liệu bên thứ ba): https://bing-webmaster-api.analyticsedge.com/getkeywordstats/
- Keyword Tool Guest MCP: https://keywordtool.io/mcp/guest
