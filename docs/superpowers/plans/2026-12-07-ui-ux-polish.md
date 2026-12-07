# UI/UX Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sửa lỗi hiển thị, trạng thái thiếu, truy cập và nhất quán thương hiệu trên `apps/web` mà không đổi hành vi nghiệp vụ, API hay schema.

**Architecture:** Monorepo npm workspaces; web Next.js App Router + Tailwind v4, token màu khai báo trong `apps/web/src/app/globals.css` (`:root` + `@theme inline`). Mọi sửa đổi chỉ ở tầng hiển thị/client state; không đụng BE, không thêm dependency.

**Tech Stack:** Next.js 16.5, React 19.3, Tailwind 4.3, vitest 5, zod qua `@seo/shared`.

**Spec:** audit trực tiếp trong file này (Phần 1 là danh sách lỗi có bằng chứng `file:dòng`).

## Global Constraints

- Chỉ sửa file liệt kê trong `Files:` của từng task. Không sửa file nào khác.
- Không đổi API/schema (`packages/shared`, `apps/api`, `apps/writer` bất động), không xóa tính năng, không thêm dependency npm.
- Không hard-code mã màu mới trong component; dùng class token (`bg-accent`, `text-muted`, `border-line`...). Màu ngữ nghĩa Tailwind hiện có (`red-*`, `emerald-*`, `amber-*`) được giữ nguyên.
- Viewport tối thiểu 768px; chữ tiếng Việt; WCAG AA (tương phản ≥ 4.5:1 cho chữ thường).
- Script thực tế của web là `typecheck` (KHÔNG phải `type-check`): `npm run typecheck -w @seo/web`.
- Trước wave 0 chạy một lần `npm run build:shared` ở gốc repo (test/typecheck cần `@seo/shared` đã build).
- Lint chạy trong thư mục `apps/web`: `npx eslint <files>`. Riêng file có `[id]` trong đường dẫn: KHÔNG truyền path trực tiếp cho eslint (ký tự `[]` bị hiểu là glob) — dùng `npm run lint -w @seo/web` (lint toàn app, phải 0 lỗi).
- Commit theo thông điệp ghi trong từng task, không thêm dòng đồng tác giả.

## Review Focus

- Bảng từ khóa ứng viên ở 768px: cuộn ngang có sẵn (`overflow-x-auto`), nhưng chọn tất cả + duyệt hàng loạt phải đúng tập đang hiện (B02).
- Bấm đúp nút gửi (Giữ/Loại, Bỏ duyệt, rerun, đồng bộ): không được nhân đôi request (B03, B04, B13, B14, B17).
- Payload SSE hỏng từ writer: không được lộ lỗi zod tiếng Anh, không được im lặng (B07).
- Nhóm sản phẩm mặc định id 36 không tồn tại: form vẫn phải gửi đúng nhóm đang hiện (B01).
- Job nền thất bại: người dùng phải nhìn thấy lý do, không bị mất thông báo (B06).

## Bằng chứng thương hiệu hupuna.com (fetch 2026-12-07)

Đã tải trang chủ, trang `https://hupuna.com/hop-carton-cung-cao-cap/`, CSS theme `wp-content/themes/hupuna/css/hupuna-base-style.css` và `wp-content/themes/hupuna/style.css`:

- Biến màu theme: `--primary-color: #06539f`, `--second-color: #333333` (chữ), `--third-color: #ffc107`, `--fourth-color: #ED2C4F`. Màu navy `#17335f` xuất hiện trong `style.css`.
- Font: body `font-family: 'Poppins-SVN'` (Roboto bị comment), `font-size: 15px`, `font-weight: 300`. Heading trong bài: `margin-top: 30px`, sau đoạn văn `20px`, sau heading khác `15px`.
- Bo góc phổ biến: 5px (17 lần), 8px (13), 10px (10); nút nổi bo tròn lớn.
- Kết luận: `globals.css` hiện tại ĐÃ khớp thương hiệu (`--accent: #06539f`, `--text: #333333`, `--yellow: #ffc107`, `--navy: #17335f`; font Be Vietnam Pro là thay thế Google Fonts hợp lý cho Poppins-SVN, giữ nguyên). Lệch thương hiệu nằm ở `competitor-dashboard.tsx` và `from-research.tsx` dùng bảng màu indigo `#5b70f5` hard-code. `--danger: #d61f42` đậm hơn đỏ brand `#ED2C4F` là CHỦ Ý (đỏ brand chỉ đạt ~4.1:1 trên nền trắng, không đạt AA) — giữ nguyên.
- Việc cần làm về token: thêm `--color-text` vào `@theme inline` (để dùng class `text-text`), đưa nền `.hint` (`#fff8e1`) thành biến, cập nhật `docs/design/README.md` đang mô tả theme tối cũ. KHÔNG đổi font, KHÔNG đổi bo góc hàng loạt.

---

## Phần 1 — Danh sách lỗi

Mức độ: **cao** = sai dữ liệu/mất tiền hoặc hỏng luồng chính; **vừa** = lỗi người dùng gặp khó nhận ra hoặc vi phạm a11y/nhất quán rõ rệt; **thấp** = polish.

| Id | File:dòng | Mô tả (điều kiện tái hiện) | Mức độ |
|---|---|---|---|
| B01 | `apps/web/src/app/research/_components/runs.tsx:15,23,61`; `apps/web/src/app/writing/_components/new-article.tsx:21,34,119-125` | Mặc định nhóm sản phẩm hard-code `CARTON = 36`. Khi catalog không có nhóm id 36 (DB mới/seed khác), select không khớp option nào nhưng state vẫn là 36 → submit gửi groupId 36, tạo lượt/bài sai nhóm hoặc lỗi BE khó hiểu. | cao |
| B02 | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx:1283-1289,1576-1578` | "Chọn tất cả" so sánh `selectedIds.length === visible.length` thay vì theo tập id. Chọn 5 từ ở bộ lọc A, đổi sang bộ lọc B cũng 5 từ → checkbox hiện "đã chọn tất cả" nhưng `selectedIds` vẫn là 5 từ cũ; "Duyệt đã chọn" (1510-1525) duyệt nhầm từ khóa không còn hiện. | cao |
| B03 | `apps/web/src/app/research/[id]/_components/workspace.tsx:72-75,248-263`; `run-view.tsx:94-102` | `sendMany` không có trạng thái busy; nút Giữ/Loại hàng loạt và select "Chuyển sang cụm" không disabled khi đang gửi. Bấm đúp → chạy lại toàn bộ N lệnh PATCH (mỗi từ một request), ghi đè chỉnh sửa và tốn thời gian. | cao |
| B04 | `apps/web/src/app/research/[id]/_components/workspace.tsx:229-234` | Nút Giữ/Loại từng dòng trong tab "Cần xem" gọi `send` không disabled khi đang gửi; bấm đúp gửi 2 PATCH. | vừa |
| B05 | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx:2129-2138` | "Sao chép Title đang chọn": `void navigator.clipboard?.writeText(...)` không await, không catch; luôn báo "Đã sao chép" kể cả khi clipboard bị chặn (không phải secure context) → người dùng dán vào WordPress không được gì. | vừa |
| B06 | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx:85-88,199-217` | Job thất bại: `onFinished(false)` → `setJobState(null)` unmount thanh tiến trình ngay lập tức; nhãn "Thất bại" và `job.data.error` biến mất trước khi người dùng kịp đọc (chỉ còn thấy nếu `run.error` được BE ghi). | vừa |
| B07 | `apps/web/src/app/writing/[id]/_components/draft-editor.tsx:101,103`; `outline-editor.tsx:88` | `RuleReportSchema.parse` / `ArticleDetailSchema.parse` ném lỗi zod ngay trong callback SSE; `use-stream.ts:62-64` bắt và hiện `cause.message` — thông báo tiếng Anh kỹ thuật ("Invalid input: expected...") thay vì tiếng Việt. | vừa |
| B08 | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx:62-63` | `fieldCls` chứa `outline-none` → xóa outline `:focus-visible` toàn cục (`globals.css:54-57`); ô nhập/select chỉ đổi màu viền nhẹ khi focus, khó thấy với người dùng bàn phím. | vừa |
| B09 | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx:1075,1733` | Chữ `text-[#858899]` trên nền trắng ~3.6:1, dưới ngưỡng AA 4.5:1; `text-[#737687]` (~4.48:1) dùng cho chữ 12px cũng sát ngưỡng. | vừa |
| B10 | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx:58-63,277` (và ~80 chỗ khác trong file); `from-research.tsx:10-11` | Toàn bộ màn đối thủ dùng bảng màu indigo hard-code (`#5b70f5`, `#5264ed`, `#e1e4ed`...) lệch thương hiệu hupuna (`--accent: #06539f`) và lệch các màn còn lại. | vừa |
| B11 | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx:665,682,1414` | Trạng thái vòng đánh giá và call AI hiện thô tiếng Anh: `{latestRound.status}` uppercase ("PARTIAL"), `{call.status}` ("ok"/"failed"/"invalid"), `status.toUpperCase()` — trong khi đã có `RUN_STATUS_LABELS` tiếng Việt cho run. | vừa |
| B12 | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx:1206,1529-1535` | `hiddenCount = candidates.length - visible.length` đếm cả từ khóa bị BỘ LỌC loại; banner nói "đã ẩn X từ điểm thấp hoặc bị loại" trong khi X gồm từ khóa đang bị lọc → hiểu nhầm còn bao nhiêu từ khóa. | vừa |
| B13 | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx:2398-2404` | Nút "Bỏ duyệt" (tab Đã duyệt) không disabled/busy; bấm đúp gửi 2 PATCH `decision: pending`. | vừa |
| B14 | `apps/web/src/app/data/_components/data-panels.tsx:56-75` | `SyncPanel` poll `for(;;)` không kiểm tra unmount, không giới hạn số vòng: rời màn hình khi đang đồng bộ → vòng lặp tiếp tục chạy và setState trên component đã unmount; job treo → nút "Đồng bộ website" disabled vĩnh viễn. | vừa |
| B15 | `apps/web/src/app/data/_components/data-panels.tsx:107-119,140-143` | Form thông tin công ty: nút Lưu không busy (bấm đúp gửi 2 PUT); lỗi lưu hiện cùng kiểu chữ với "Đã lưu" (không đỏ, không `role="alert"`) → người dùng tưởng đã lưu thành công. | vừa |
| B16 | `apps/web/src/app/research/[id]/_components/run-view.tsx:22-46` | `VolumeUpload`: không có busy state, chọn file lần nữa khi đang upload gửi request thứ hai; lỗi upload hiện qua `role="status"` màu thường, không phân biệt với thông báo thành công. | vừa |
| B17 | `apps/web/src/app/research/[id]/_components/run-view.tsx:104-116,148-149` | Menu "Lọc lại"/"Phân cụm lại" không guard bấm đúp; mỗi lần bấm là một lượt chạy AI/tra cứu tốn phí. | vừa |
| B18 | `apps/web/src/app/research/_components/labels.ts:28-33` (dùng ở `workspace.tsx:320`, `keyword-panel`, `cluster-panel`, `new-article.tsx:131-136`) | Nhãn intent tiếng Anh thuần ("Informational"...) trong khi màn đối thủ dùng tiếng Việt (`workspace-helpers.ts:36-41` "Tìm hiểu (Informational)"...) — cùng khái niệm, hai bộ nhãn. | vừa |
| B19 | `apps/web/src/app/writing/_components/new-article.tsx:66-99` | Khi có bài tiêu đề tương tự: bài ĐÃ được tạo ở server (65) nhưng card cảnh báo chỉ có nút "Tiếp tục mở bài viết", không có lối về danh sách; người dùng bấm lại form tạo thêm bài trùng. | vừa |
| B20 | `apps/web/src/app/research/[id]/_components/workspace.tsx:48,150,283` | Lỗi tải `competitors/runs` bị nuốt (không UI nào hiện `competitors.error`). Khi lỗi, `keywordRunId`/`competitorRun` không tìm thấy run cũ → nút hiện "Nghiên cứu đối thủ" (tạo mới, tốn điểm SERP) thay vì "Mở nghiên cứu đối thủ". | vừa |
| B21 | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx:794` | Ngày lấy dữ liệu hiện `dk.fetchedAt.slice(0, 10)` (ISO `2026-12-07`) trong khi các màn khác dùng `toLocaleDateString("vi-VN")` (`runs.tsx:110`, `article-list.tsx:123`). | thấp |
| B22 | `apps/web/src/app/research/[id]/_components/workspace.tsx:224,321` | Lượt tìm hiện số thô (`1200`) trong khi màn đối thủ dùng `toLocaleString("vi-VN")` (`competitor-dashboard.tsx:780,970,1842`) — định dạng số không nhất quán. | thấp |
| B23 | `apps/web/src/app/competitors/_components/workspace-helpers.ts:60` | `CONSENSUS_LABELS.single = "Partial (1 AI)"` — tiếng Anh lẫn trong bộ nhãn tiếng Việt. | thấp |
| B24 | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx:399-405` | Nút đóng notice "×" không có `aria-label` (nút đóng ErrorBanner dòng 146 thì có). | thấp |
| B25 | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx:2416-2419` | Heading khối handoff lộ endpoint kỹ thuật `` `GET /competitors/runs/{runId}/approved-keywords` `` cho người dùng marketing. | thấp |
| B26 | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx:716-720` | `StatCard` value `truncate` không có `title` → từ khóa/domain dài bị cắt cụt, không cách nào xem đầy đủ. | thấp |
| B27 | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx:2386-2389` | Khi `consensus.score === null` hiện chuỗi "—/100" khó hiểu. | thấp |
| B28 | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx:410-471` | `role="tablist"`/`role="tab"` + `aria-selected` nhưng thiếu `aria-controls` và không có `role="tabpanel"` cho vùng nội dung. | thấp |
| B29 | `apps/web/src/app/writing/_components/article-list.tsx:34-40` | Ô tìm kiếm nối thẳng vào path `useLoad` → mỗi ký tự gõ là một request BE, không debounce. | thấp |
| B30 | `apps/web/src/lib/be-client.ts:44-47` | Thông báo lỗi mạng lộ chi tiết kỹ thuật cho người dùng cuối: "Kiểm tra API đang chạy tại http://localhost:4000, Redis và cấu hình BE_API_KEY." | thấp |
| B31 | `apps/web/src/app/writing/[id]/_utils/seo-check.ts:47` | Mật độ hiện `density.toFixed(1)` → "1.5%" dấu chấm, trong khi nhãn tiếng Việt dùng dấu phẩy "0,5–2,5%". | thấp |
| B32 | `apps/web/src/app/globals.css:350` | `.hint` hard-code `background: #fff8e1` — mã hex duy nhất còn sót trong lớp components. | thấp |
| B33 | `docs/design/README.md:9-33` | Tài liệu design mô tả theme TỐI (Figma nickelfox, `page #171821`, font Inter) trong khi code hiện là theme SÁNG hupuna — người làm sau đọc sẽ hiểu sai hệ thống. | thấp |
| B34 | `apps/web/src/app/login/login-form.tsx:39,43,46,50` | Form login dùng class thô (`rounded border px-3 py-2`, `text-red-600`) thay vì token `.field`/`.btn`/`text-danger`. | thấp |
| B35 | `apps/web/src/app/page.tsx:21-31` | Trang chính chỉ có tiêu đề, không dẫn dắt người dùng marketing tới các màn (sidebar ẩn chữ ở màn hẹp). | thấp |
| B36 | `apps/web/src/app/research/[id]/_components/competitor-button.tsx:36`; `competitors/_components/from-research.tsx:21,59,75` | Thông báo lỗi `role="alert"` không có màu danger, không có nút thử lại (riêng from-research). | thấp |
| B37 | `apps/web/src/app/writing/[id]/_components/export-tab.tsx:147`; `research/[id]/_utils/export-csv.ts:44` | `URL.revokeObjectURL(url)` gọi ngay sau `link.click()` — có thể hủy download trên Firefox; nên hoãn lại. | thấp |
| B38 | `apps/web/src/app/writing/[id]/_components/draft-editor.tsx:214-218` | Nút "Bỏ qua" finding không `disabled={stream.busy}` trong khi "AI sửa" bên cạnh thì có → bỏ qua lỗi giữa lúc AI đang viết lại. | thấp |
| B39 | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx:1673-1683` | Nút "Quay về bản AI" của từ khóa không `disabled={saving}` (các nút Duyệt/Loại cùng hàng thì có). | thấp |
| B40 | `apps/web/src/app/research/[id]/_components/run-view.tsx:53,58` | Cùng một số tiền hiện hai kiểu: confirm "$0,09" (53) nhưng kết quả `phí $${r.cost}` → "$0.09" (58). | thấp |

Tổng: **3 cao, 17 vừa, 20 thấp = 40 lỗi**.

---

## Phần 2 — Plan sửa

Quy ước chung cho mọi task:
- Đọc file trước khi sửa; chỉ sửa đúng phạm vi nêu. Giữ nguyên comment và style hiện có.
- Verify (chạy ở gốc repo trừ eslint): `npm run typecheck -w @seo/web` → 0 lỗi; `npm test -w @seo/web` → pass; `npx eslint <files>` (workdir `apps/web`) → 0 lỗi.
- Wave 0 chạy trước tiên và một mình; các task cùng wave KHÔNG chung file.

### Task T1 (wave 0): Token màu trong globals.css + tài liệu design

**Files:**
- Modify: `apps/web/src/app/globals.css`
- Modify: `docs/design/README.md`

**Lỗi xử lý:** B32, B33 (chuẩn bị token `text-text` cho T2).

**Thay đổi cụ thể:**
1. `globals.css`, trong `:root` (sau dòng 19 `--danger`): thêm `--hint-bg: #fff8e1;`.
2. `globals.css`, trong `@theme inline` (khối dòng 23-37): thêm `--color-text: var(--text);` và `--color-hint-bg: var(--hint-bg);`.
3. `globals.css` `.hint` (dòng 350): đổi `background: #fff8e1;` thành `background: var(--hint-bg);`.
4. Viết lại `docs/design/README.md` cho khớp code hiện tại: theme SÁNG lấy theo hupuna.com (đã kiểm chứng 2026-12-07 từ `hupuna-base-style.css`): bảng màu đúng `:root` hiện tại (`page #f3f4f7`, `surface #ffffff`, `raised #f7f8fa`, `line #e5e7eb`, `text #333333`, `muted #6b7280`, `accent #06539f`, `on-accent #ffffff`, `navy #17335f`, `yellow #ffc107`, `orange #a16207`, `blue #1d6fd1`, `pink #f2c8ed`, `danger #d61f42`, `hint-bg #fff8e1`); ghi chú `--danger` đậm hơn đỏ brand `#ED2C4F` để đạt AA; font Be Vietnam Pro (thay Poppins-SVN của hupuna.com); giữ bảng "Thành phần dùng chung" (Shell/Card/button/primary/field/Problem/Sidebar) và quy tắc "không viết mã màu trong component".

**Verify:** `npm run build:shared` (một lần đầu tiên), `npm run typecheck -w @seo/web`, `npm test -w @seo/web`, `npx eslint src/app/globals.css` không áp dụng (css) → chỉ cần typecheck + test.
**Commit:** `fix: dùng biến màu cho hint, thêm token text và cập nhật tài liệu design`

### Task T2 (wave 1): Màn đối thủ về đúng bảng màu thương hiệu + focus/tương phản

**Files:**
- Modify: `apps/web/src/app/competitors/_components/competitor-dashboard.tsx`
- Modify: `apps/web/src/app/competitors/_components/from-research.tsx`

**Lỗi xử lý:** B08, B09, B10, B24, B26, B36 (phần from-research).

**Thay đổi cụ thể (chỉ đổi class/màu, KHÔNG đổi logic):**
1. Thay 3 hằng class đầu file `competitor-dashboard.tsx` (dòng 58-63) bằng:
   ```ts
   const primaryBtn =
     "rounded-md bg-accent px-3.5 py-2 text-sm font-medium text-on-accent hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-50";
   const secondaryBtn =
     "rounded-md border border-line bg-surface px-3 py-1.5 text-sm font-medium text-text hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-50";
   const fieldCls =
     "rounded-md border border-line bg-surface px-3 py-2 text-sm text-text focus:border-accent";
   ```
   (bỏ `outline-none` — khôi phục focus outline toàn cục, B08).
2. Thay thế toàn file (dùng replace-all theo từng cặp, kể cả trong chuỗi class ghép) ánh xạ sau. GIỮ NGUYÊN các class màu ngữ nghĩa `red-*`, `emerald-*`, `amber-*`, `blue-*`, `purple-*` và `text-white`:
   - `bg-[#5b70f5]` → `bg-accent`; `hover:bg-[#4b60e5]` → `hover:bg-accent/90`; `accent-[#5b70f5]` → `accent-accent`; `ring-[#5b70f5]` → `ring-accent`; `border-[#5b70f5]` → `border-accent`; `hover:border-[#6575f5]` → `hover:border-accent`; `hover:text-[#5264ed]` → `hover:text-accent`; `hover:border-[#b5bff8]` → `hover:border-accent/50`
   - `text-[#5b70f5]`, `text-[#5264ed]`, `text-[#4556d6]`, `text-[#3659b8]` → `text-accent`
   - `bg-[#eef1ff]`, `bg-[#eef4ff]`, `bg-[#f4f6ff]`, `bg-[#f8f9ff]` → `bg-accent/10`; `border-[#d6dcff]` → `border-accent/30`
   - `text-[#292c3c]`, `text-[#1f2230]`, `text-[#383b4a]`, `text-[#3d4050]`, `text-[#444758]`, `text-[#55596a]` → `text-text`
   - `text-[#686b7a]`, `text-[#737687]`, `text-[#858899]` → `text-muted` (B09)
   - `border-[#e1e4ed]`, `border-[#d9dce6]`, `border-[#dfe2eb]`, `border-[#e8eaf0]`, `border-[#eef0f5]`, `border-[#edf0f5]`, `border-[#e5e7ef]`, `border-[#dfe2ec]` → `border-line`
   - `bg-[#f7f8fc]`, `bg-[#fafbfe]`, `bg-[#f2f4fb]`, `bg-[#f0f2f8]`, `bg-[#eef0f7]` → `bg-raised`; `hover:bg-[#fafbfe]` → `hover:bg-raised`; `hover:bg-[#f2f4fb]` → `hover:bg-raised`
   - `bg-white` → `bg-surface`; `bg-white/70` → `bg-surface/70`; `hover:bg-white` → `hover:bg-surface`; `bg-white/20` giữ nguyên (nền trong suốt trên nút active)
   - `text-[#292c3c]` trong `pre` (2428) cũng thành `text-text`.
3. Nút đóng notice (dòng 399-405): thêm `aria-label="Đóng thông báo"` (B24).
4. `StatCard` (dòng 718): thêm `title={value}` vào thẻ `<p>` có `truncate` (B26).
5. `from-research.tsx` dòng 10-11:
   ```ts
   const field = "rounded-lg border border-line bg-surface px-3 py-2 text-sm";
   const submit = "rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent disabled:opacity-50";
   ```
   Các `<p role="alert">` (dòng 21, 59, 75): thêm class `text-danger` (B36).
6. Soát lại: không còn chuỗi `#[0-9a-fA-F]{6}` nào trong 2 file (trừ comment nếu có).

**Verify:** `npm run typecheck -w @seo/web`; `npm test -w @seo/web`; `npx eslint src/app/competitors/_components/competitor-dashboard.tsx src/app/competitors/_components/from-research.tsx` (workdir `apps/web`).
**Commit:** `fix: màn đối thủ dùng token màu hupuna, khôi phục focus và tương phản AA`

### Task T3 (wave 1): Bỏ hard-code nhóm sản phẩm id 36 ở hai form tạo mới

**Files:**
- Modify: `apps/web/src/app/research/_components/runs.tsx`
- Modify: `apps/web/src/app/writing/_components/new-article.tsx`

**Lỗi xử lý:** B01.

**Thay đổi cụ thể (cùng một khuôn cho cả hai file):**
1. Xóa hằng `CARTON` (runs.tsx:15, new-article.tsx:21).
2. `useState(CARTON)` → `useState<number | null>(null)`.
3. Thêm ngay sau chỗ gọi `useLoad(Groups, ...)`:
   ```ts
   const currentGroup = groupId ?? groups.data?.[0]?.id ?? null;
   ```
4. Select nhóm: `value={currentGroup ?? ""}`; khi `!groups.data` render `<option value="">Đang tải nhóm…</option>` (new-article dòng 120 bỏ `value={CARTON}`); `onChange` giữ `setGroupId(Number(e.target.value))`.
5. Trong submit, trước khi parse: nếu `currentGroup === null` thì `setError("Chưa có nhóm sản phẩm. Hãy đồng bộ website ở màn Dữ liệu trước.")` và return (runs.tsx dùng `setState({ error: ... })`). Body parse dùng `groupId: currentGroup` (đã chắc chắn là number sau guard).
6. Nút submit giữ điều kiện disabled hiện có (`!groups.data?.length`).
7. Không đổi `readCreateRun`, không đổi test `create-run.test.ts` (util giữ nguyên chữ ký).

**Verify:** `npm run typecheck -w @seo/web`; `npm test -w @seo/web`; `npx eslint src/app/research/_components/runs.tsx src/app/writing/_components/new-article.tsx`.
**Commit:** `fix: chọn nhóm sản phẩm mặc định theo catalog thay vì hard-code id 36`

### Task T4 (wave 1): Thống nhất nhãn intent tiếng Việt + thêm nhãn trạng thái vòng AI

**Files:**
- Modify: `apps/web/src/app/research/_components/labels.ts`
- Modify: `apps/web/src/app/research/[id]/_utils/export-csv.test.ts`
- Modify: `apps/web/src/app/competitors/_components/workspace-helpers.ts`

**Lỗi xử lý:** B18, B23 (cung cấp nhãn cho T8).

**Thay đổi cụ thể:**
1. `labels.ts` `INTENT` (dòng 28-33) đổi giá trị (giữ nguyên key):
   ```ts
   export const INTENT: Record<Intent, string> = {
     informational: "Tìm hiểu (Informational)",
     commercial: "So sánh / Tham khảo (Commercial)",
     transactional: "Mua hàng (Transactional)",
     navigational: "Điều hướng (Navigational)",
   };
   ```
2. `export-csv.test.ts` dòng 60-61: thay `Transactional` trong 2 chuỗi expected bằng `Mua hàng (Transactional)` (CSV dùng `INTENT[intent]` tại `export-csv.ts:22`).
3. `workspace-helpers.ts` dòng 60: `single: "Partial (1 AI)"` → `single: "Một AI (partial)"`.
4. `workspace-helpers.ts`: thêm import type `ReviewRoundStatus`, `ReviewCallDto` từ `@seo/shared` và 2 export mới (T8 sẽ dùng):
   ```ts
   export const ROUND_STATUS_LABELS: Record<ReviewRoundStatus, string> = {
     queued: "Chờ chạy",
     running: "Đang chạy",
     done: "Hoàn tất",
     partial: "Hoàn tất một phần",
     failed: "Thất bại",
   };
   export const CALL_STATUS_LABELS: Record<ReviewCallDto["status"], string> = {
     ok: "Đạt",
     failed: "Lỗi",
     invalid: "Không hợp lệ",
   };
   ```
   (Enum nguồn: `packages/shared/src/competitor.schema.ts:547-553,562`.)

**Verify:** `npm run typecheck -w @seo/web`; `npm test -w @seo/web` (test export-csv phải pass với nhãn mới); `npm run lint -w @seo/web` (có file `[id]`).
**Commit:** `fix: thống nhất nhãn intent tiếng Việt và thêm nhãn trạng thái vòng đánh giá AI`

### Task T5 (wave 2): Màn đối thủ — chọn đúng tập đang hiện, chống bấm đúp, clipboard thật

**Files:**
- Modify: `apps/web/src/app/competitors/_components/competitor-dashboard.tsx`

**Lỗi xử lý:** B02, B05, B13, B39.

**Thay đổi cụ thể (trong `CandidatesTab` và `ApprovedTab`):**
1. B02 — thêm `useEffect` xóa chọn khi đổi bộ lọc (đặt sau các khai báo state của `CandidatesTab`):
   ```ts
   useEffect(() => {
     setSelectedIds([]);
   }, [filterDecision, filterLabel, onlyNeedsReview, showAll]);
   ```
   (`useEffect` đã được import ở đầu file.)
2. B02 — thay `toggleAllVisible` (1283-1289) và điều kiện checked của checkbox đầu bảng (1576-1578) bằng kiểm tra theo tập:
   ```ts
   const allVisibleSelected = visible.length > 0 && visible.every((c) => selectedIds.includes(c.id));
   function toggleAllVisible() {
     setSelectedIds(allVisibleSelected ? [] : visible.map((c) => c.id));
   }
   ```
   Checkbox: `checked={allVisibleSelected}`.
3. B05 — nút "Sao chép Title đang chọn" (2129-2138): onClick thành async, chỉ báo thành công khi ghi clipboard thật:
   ```ts
   onClick={async () => {
     try {
       await navigator.clipboard.writeText(activeTitle);
       onNotice(`Đã sao chép Title: "${activeTitle}"`);
     } catch {
       onError("Không sao chép được vào clipboard. Hãy bôi đen title và copy thủ công.");
     }
   }}
   ```
4. B13 — `ApprovedTab`: thêm `const [removing, setRemoving] = useState<number | null>(null);`; trong `removeApproval` bọc `setRemoving(id)` trước try và `finally { setRemoving(null); }`; nút "Bỏ duyệt" (2398-2404) thêm `disabled={removing === c.id}` và class `disabled:opacity-50`.
5. B39 — nút "Quay về bản AI" của từ khóa (1674-1683): thêm `disabled={saving}` và class `disabled:opacity-50`.

**Verify:** `npm run typecheck -w @seo/web`; `npm test -w @seo/web`; `npx eslint src/app/competitors/_components/competitor-dashboard.tsx`.
**Commit:** `fix: chọn tất cả theo tập đang hiện, chống bấm đúp và báo clipboard đúng thực tế`

### Task T6 (wave 2): Workspace nghiên cứu — trạng thái đang gửi cho mọi nút ghi

**Files:**
- Modify: `apps/web/src/app/research/[id]/_components/run-view.tsx`
- Modify: `apps/web/src/app/research/[id]/_components/workspace.tsx`

**Lỗi xử lý:** B03, B04, B16, B17, B20.

**Thay đổi cụ thể:**
1. `run-view.tsx` `RunView`: thêm `const [sending, setSending] = useState(false);`. Bọc thân `send` và `sendMany` (83-102): `setSending(true)` đầu, `finally { setSending(false); }` (giữ nguyên logic setProblem/setVersion). Truyền `sending={sending}` xuống `<Workspace ...>` (182).
2. `run-view.tsx` `rerun` (104-116): đầu hàm `if (sending) return;`, bọc try/finally `setSending(true/false)` quanh toàn bộ thân (kể cả nhánh confirm). Hai `MenuItem` "Lọc lại"/"Phân cụm lại" (148-149) không cần disabled riêng vì guard trong `rerun` đã chặn bấm đúp; TUY NHIÊN để phản hồi thị giác, truyền thêm prop `disabled?: boolean` vào `MenuItem` (206-218) → `<button ... disabled={disabled}>` và dùng `disabled={sending}` cho 2 mục này.
3. `run-view.tsx` `VolumeUpload` (22-46): thêm `const [busy, setBusy] = useState(false);` và `const [failed, setFailed] = useState(false);`; trong `upload`: `setBusy(true); setFailed(false)` đầu, `finally setBusy(false)`; catch thêm `setFailed(true)`. Input file thêm `disabled={busy}`; label thêm class `aria-busy` không cần — đổi nhãn khi busy: `{busy ? "Đang nhập..." : "Nhập file"}`. Span message (43): `className={failed ? "text-sm text-danger" : "text-sm"}` và `role={failed ? "alert" : "status"}`.
4. `workspace.tsx`: thêm `sending: boolean` vào `Props` (39) và tham số hàm `Workspace` (41). Disabled khi `sending` cho: nút Giữ/Loại từng dòng (229, 232), nút Giữ/Loại hàng loạt (248, 251), select "Chuyển sang cụm" (256), nút "Đặt làm từ chính" (266). Giữ nguyên logic `patch`.
5. `workspace.tsx` B20: import thêm `Problem` từ `../../../_components/ui` (dòng 7); ngay đầu `<section className="card ...">` (117) render:
   ```tsx
   {competitors.error && <Problem message={competitors.error} retry={competitors.reload} />}
   ```

**Verify:** `npm run typecheck -w @seo/web`; `npm test -w @seo/web`; `npm run lint -w @seo/web` (có file `[id]`).
**Commit:** `fix: khóa nút khi đang gửi trong workspace từ khóa và hiện lỗi tải danh sách đối thủ`

### Task T7 (wave 2): Màn Dữ liệu — vòng poll đồng bộ an toàn + form công ty có busy/lỗi đỏ

**Files:**
- Modify: `apps/web/src/app/data/_components/data-panels.tsx`

**Lỗi xử lý:** B14, B15.

**Thay đổi cụ thể:**
1. `SyncPanel` (53-87): import thêm `useEffect, useRef` từ react. Thêm:
   ```ts
   const alive = useRef(true);
   useEffect(() => () => { alive.current = false; }, []);
   ```
   Trong vòng `for(;;)`: sau mỗi `await` (sleep và callBe) thêm `if (!alive.current) return;`. Đổi `for (;;)` thành `for (let i = 0; i < 150; i++)` (~5 phút với WAIT_MS 2000); hết vòng thì `throw new Error("Đồng bộ chạy quá 5 phút, hãy kiểm tra lại job ở backend rồi thử lại.");`. Giữ nguyên thông báo tiến độ.
2. `CompanyFields` (100-145): thêm `const [busy, setBusy] = useState(false);`; đổi `message` thành `const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);`. Trong `save`: `setBusy(true)` đầu, `finally setBusy(false)`; thành công `setMessage({ text: "Đã lưu", ok: true })`, catch `setMessage({ text: errorMessage(cause), ok: false })`. Nút submit (140) thêm `disabled={busy}` và nhãn `{busy ? "Đang lưu..." : "Lưu"}`. Dòng 143:
   ```tsx
   {message && (
     <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "" : "text-danger"}`}>
       {message.text}
     </p>
   )}
   ```

**Verify:** `npm run typecheck -w @seo/web`; `npm test -w @seo/web`; `npx eslint src/app/data/_components/data-panels.tsx`.
**Commit:** `fix: dừng poll đồng bộ khi rời màn hình, form công ty có trạng thái busy và lỗi đỏ`

### Task T8 (wave 3): Màn đối thủ — hiển thị đúng trạng thái job, nhãn Việt, ngày Việt, tab a11y

**Files:**
- Modify: `apps/web/src/app/competitors/_components/competitor-dashboard.tsx`

**Lỗi xử lý:** B06, B11, B12, B21, B25, B27, B28. (Phụ thuộc T2 và T4 đã xong.)

**Thay đổi cụ thể:**
1. B06 — `JobProgressBar`: đổi chữ ký `onFinished: (completed: boolean, result?: unknown, error?: string) => void`; trong `useEffect` (85-88) gọi `onFinished(false, undefined, job.data.error)` khi failed (thêm `job.data?.error` vào deps). `handleJobFinished` (199-217): khi `!completed` → `setProblem(\`Tác vụ "${jobState?.label ?? "nền"}" thất bại.${error ? ` Lý do: ${error}` : ""}\`)` rồi mới `setJobState(null); refresh();` (ErrorBanner sẵn có sẽ hiện lỗi kèm nút đóng; `jobState` đã có sẵn trong closure của `CompetitorDashboard`).
2. B11 — import thêm `ROUND_STATUS_LABELS, CALL_STATUS_LABELS` từ `./workspace-helpers`. Dòng 665: `{latestRound.status}` → `{ROUND_STATUS_LABELS[latestRound.status]}` (bỏ class `uppercase`). Dòng 682: `{call.status}` → `{CALL_STATUS_LABELS[call.status]}`. Dòng 1414: `{workspace.latestRound.status.toUpperCase()}` → `{ROUND_STATUS_LABELS[workspace.latestRound.status]}`.
3. B12 — trong `CandidatesTab`, thay `const hiddenCount = candidates.length - visible.length;` (1206) bằng:
   ```ts
   const cappedCount = filteredAll.length - visible.length;
   ```
   Banner (1529-1544): điều kiện `cappedCount > 0`; nội dung: `Đang rút gọn còn top {visible.length}/{filteredAll.length} từ khóa khớp bộ lọc (ẩn {cappedCount} từ khóa điểm thấp). Tổng cộng {candidates.length} từ khóa.`; nút giữ nguyên `setShowAll(true)`. Điều kiện "Thu gọn" (1545): `showAll && filteredAll.length > SHORTLIST_CAP`.
4. B21 — dòng 794: `{dk.fetchedAt.slice(0, 10)}` → `{new Date(dk.fetchedAt).toLocaleDateString("vi-VN")}`.
5. B25 — heading 2417-2419: `Payload handoff (\`GET ...\`)` → `Dữ liệu từ khóa đã duyệt cho bước dàn ý (JSON)`.
6. B27 — dòng 2386-2389: khi `c.consensus` tồn tại, hiện `c.consensus.score !== null ? \`${c.consensus.score}/100 · ${CONSENSUS_LABELS[c.consensus.state]}\` : \`Chưa có điểm · ${CONSENSUS_LABELS[c.consensus.state]}\``.
7. B28 — nav tablist (410-471): mỗi button thêm `id={\`competitor-tab-${id}\`}` và `aria-controls="competitor-tabpanel"`. Bọc toàn bộ khối nội dung điều kiện (475-541, từ `{activeRunId === null ? (` đến hết khối) trong `<div id="competitor-tabpanel" role="tabpanel" aria-label="Nội dung mục đang chọn">...</div>`. Không thêm roving tabindex (giữ nguyên hành vi focus hiện tại).

**Verify:** `npm run typecheck -w @seo/web`; `npm test -w @seo/web`; `npx eslint src/app/competitors/_components/competitor-dashboard.tsx`.
**Commit:** `fix: hiện lỗi job nền, nhãn trạng thái và ngày tiếng Việt, đếm ẩn đúng và tabpanel a11y`

### Task T9 (wave 3): Bắt payload SSE hỏng bằng safeParse, không lộ lỗi zod tiếng Anh

**Files:**
- Modify: `apps/web/src/app/writing/[id]/_components/draft-editor.tsx`
- Modify: `apps/web/src/app/writing/[id]/_components/outline-editor.tsx`

**Lỗi xử lý:** B07, B38.

**Thay đổi cụ thể:**
1. `draft-editor.tsx` dòng 101:
   ```ts
   if (name === "report") {
     const r = RuleReportSchema.safeParse(p.report);
     if (r.success) setReport(r.data);
     else setError("Dữ liệu chấm bài từ máy chủ không hợp lệ. Hãy bấm chấm lại.");
   }
   ```
2. `draft-editor.tsx` dòng 103:
   ```ts
   if (name === "done") {
     const d = ArticleDetailSchema.safeParse(p.detail);
     if (d.success) final = d.data;
     else failure = "Dữ liệu bài viết từ máy chủ không hợp lệ. Hãy tải lại trang.";
   }
   ```
   (`final` và `failure` đã khai báo trong `write`; giữ nguyên luồng reload phía sau.)
3. `outline-editor.tsx` dòng 88:
   ```ts
   if (name === "done") {
     const d = ArticleDetailSchema.safeParse(payload.detail);
     if (d.success) replace(d.data);
     else setError("Dữ liệu dàn ý từ máy chủ không hợp lệ. Hãy tải lại trang.");
   }
   ```
4. B38 — `draft-editor.tsx` nút "Bỏ qua" (215): thêm `disabled={stream.busy}`.

**Verify:** `npm run typecheck -w @seo/web`; `npm test -w @seo/web`; `npm run lint -w @seo/web` (có file `[id]`).
**Commit:** `fix: validate payload SSE bằng safeParse và báo lỗi tiếng Việt thay vì lỗi zod`

### Task T10 (wave 3): Sửa nhỏ màn viết bài và thư viện — debounce, thông báo lỗi, định dạng, download

**Files:**
- Modify: `apps/web/src/app/writing/_components/new-article.tsx`
- Modify: `apps/web/src/app/writing/_components/article-list.tsx`
- Modify: `apps/web/src/lib/be-client.ts`
- Modify: `apps/web/src/app/writing/[id]/_utils/seo-check.ts`
- Modify: `apps/web/src/app/writing/[id]/_components/export-tab.tsx`
- Modify: `apps/web/src/app/research/[id]/_utils/export-csv.ts`

**Lỗi xử lý:** B19, B29, B30, B31, B37.

**Thay đổi cụ thể:**
1. B19 — `new-article.tsx` card cảnh báo (93-97): cạnh nút "Tiếp tục mở bài viết" thêm `<Link href="/writing" className={button}>Về danh sách bài</Link>` (import `Link` từ `next/link`, `button` từ `../../_components/ui` — file đã import `Card, field, Problem, primary`, thêm `button`). KHÔNG xóa bài đã tạo, KHÔNG đổi luồng submit.
2. B29 — `article-list.tsx`: import thêm `useEffect`. Thêm state debounce:
   ```ts
   const [debouncedQuery, setDebouncedQuery] = useState("");
   useEffect(() => {
     const t = setTimeout(() => setDebouncedQuery(query.trim()), 300);
     return () => clearTimeout(t);
   }, [query]);
   ```
   Dòng 35 dùng `debouncedQuery` thay `query.trim()` (giữ nguyên phần `status`).
3. B30 — `be-client.ts` dòng 46: đổi thông báo thành `"Không kết nối được máy chủ dữ liệu. Hãy kiểm tra backend đang chạy rồi thử lại."` (bỏ localhost:4000/Redis/BE_API_KEY). Test `be-client.test.ts` chỉ assert thông báo 409 — không ảnh hưởng.
4. B31 — `seo-check.ts` dòng 47: detail thành `` `${density.toFixed(1).replace(".", ",")}% (${count} lần)` ``. Test chỉ assert id `"density"`, không assert detail.
5. B37 — `export-tab.tsx` dòng 147 và `export-csv.ts` dòng 44: `URL.revokeObjectURL(url);` → `setTimeout(() => URL.revokeObjectURL(url), 1000);`.

**Verify:** `npm run typecheck -w @seo/web`; `npm test -w @seo/web`; `npm run lint -w @seo/web` (có file `[id]`).
**Commit:** `fix: debounce tìm bài, thông báo lỗi thân thiện, định dạng mật độ và hoãn revoke URL download`

### Task T11 (wave 4): Sửa nhỏ còn lại — định dạng số, màu lỗi, trang chính, login

**Files:**
- Modify: `apps/web/src/app/research/[id]/_components/workspace.tsx`
- Modify: `apps/web/src/app/research/[id]/_components/run-view.tsx`
- Modify: `apps/web/src/app/research/[id]/_components/competitor-button.tsx`
- Modify: `apps/web/src/app/login/login-form.tsx`
- Modify: `apps/web/src/app/page.tsx`

**Lỗi xử lý:** B22, B34, B35, B36 (phần competitor-button), B40. (Phụ thuộc T6 đã xong với workspace/run-view.)

**Thay đổi cụ thể:**
1. B22 — `workspace.tsx` dòng 224: `{k.volume ?? <span className="text-muted">chưa có số</span>}` → `{k.volume !== null ? k.volume.toLocaleString("vi-VN") : <span className="text-muted">chưa có số</span>}`. Dòng 321: `{row.volume ?? "chưa có số"}` → `{row.volume !== null ? row.volume.toLocaleString("vi-VN") : "chưa có số"}`.
2. B40 — `run-view.tsx` dòng 58: `phí $${r.cost}` → `phí $${r.cost.toLocaleString("vi-VN")}`.
3. B36 — `competitor-button.tsx` dòng 36: thêm `text-danger` vào class span lỗi.
4. B34 — `login-form.tsx`: import `{ button, field, primary }` từ `../_components/ui`; hai input (39, 43) dùng `className={field}`; nút submit (50) dùng `className={primary}` (bỏ class thô, giữ `disabled`); p lỗi (46) `text-red-600` → `text-danger`.
5. B35 — `page.tsx` `HomePage`: import `Link` từ `next/link`; sau `<header>` thêm:
   ```tsx
   <p className="text-sm text-muted">Chọn một bước để bắt đầu:</p>
   <nav aria-label="Các bước chính" className="flex flex-col gap-3">
     <Link href="/writing" className="card font-semibold">Viết bài — tạo bài chuẩn SEO từ một từ khóa</Link>
     <Link href="/research" className="card font-semibold">Nghiên cứu từ khóa — từ vài từ gốc tới danh sách cụm nên viết</Link>
     <Link href="/competitors" className="card font-semibold">Nghiên cứu đối thủ — xem top Google và duyệt từ khóa đề xuất</Link>
     <Link href="/data" className="card font-semibold">Dữ liệu — đồng bộ website và thông tin công ty</Link>
   </nav>
   ```
   Giữ nguyên `UserMenu`/Suspense hiện có.

**Verify:** `npm run typecheck -w @seo/web`; `npm test -w @seo/web`; `npm run lint -w @seo/web` (có file `[id]`).
**Commit:** `fix: định dạng số tiếng Việt, màu lỗi thống nhất, trang chính có dẫn dắt và login dùng token`

---

## Parallel run

Model cho mọi task: `opencode-go/deepseek-v4.1-flash`. Tối đa 3 task/wave; task cùng wave không chung file. Wave chạy tuần tự (wave sau chỉ bắt đầu khi wave trước commit xong).

| Wave | Task | Model | Files it owns | Verify command |
|---|---|---|---|---|
| 0 | T1 | opencode-go/deepseek-v4.1-flash | `apps/web/src/app/globals.css`, `docs/design/README.md` | `npm run build:shared && npm run typecheck -w @seo/web && npm test -w @seo/web` |
| 1 | T2 | opencode-go/deepseek-v4.1-flash | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx`, `apps/web/src/app/competitors/_components/from-research.tsx` | `npm run typecheck -w @seo/web && npm test -w @seo/web` + eslint 2 file (workdir apps/web) |
| 1 | T3 | opencode-go/deepseek-v4.1-flash | `apps/web/src/app/research/_components/runs.tsx`, `apps/web/src/app/writing/_components/new-article.tsx` | như trên + eslint 2 file |
| 1 | T4 | opencode-go/deepseek-v4.1-flash | `apps/web/src/app/research/_components/labels.ts`, `apps/web/src/app/research/[id]/_utils/export-csv.test.ts`, `apps/web/src/app/competitors/_components/workspace-helpers.ts` | như trên + `npm run lint -w @seo/web` |
| 2 | T5 | opencode-go/deepseek-v4.1-flash | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx` | như trên + eslint 1 file |
| 2 | T6 | opencode-go/deepseek-v4.1-flash | `apps/web/src/app/research/[id]/_components/run-view.tsx`, `apps/web/src/app/research/[id]/_components/workspace.tsx` | như trên + `npm run lint -w @seo/web` |
| 2 | T7 | opencode-go/deepseek-v4.1-flash | `apps/web/src/app/data/_components/data-panels.tsx` | như trên + eslint 1 file |
| 3 | T8 | opencode-go/deepseek-v4.1-flash | `apps/web/src/app/competitors/_components/competitor-dashboard.tsx` | như trên + eslint 1 file |
| 3 | T9 | opencode-go/deepseek-v4.1-flash | `apps/web/src/app/writing/[id]/_components/draft-editor.tsx`, `apps/web/src/app/writing/[id]/_components/outline-editor.tsx` | như trên + `npm run lint -w @seo/web` |
| 3 | T10 | opencode-go/deepseek-v4.1-flash | `apps/web/src/app/writing/_components/new-article.tsx`, `apps/web/src/app/writing/_components/article-list.tsx`, `apps/web/src/lib/be-client.ts`, `apps/web/src/app/writing/[id]/_utils/seo-check.ts`, `apps/web/src/app/writing/[id]/_components/export-tab.tsx`, `apps/web/src/app/research/[id]/_utils/export-csv.ts` | như trên + `npm run lint -w @seo/web` |
| 4 | T11 | opencode-go/deepseek-v4.1-flash | `apps/web/src/app/research/[id]/_components/workspace.tsx`, `apps/web/src/app/research/[id]/_components/run-view.tsx`, `apps/web/src/app/research/[id]/_components/competitor-button.tsx`, `apps/web/src/app/login/login-form.tsx`, `apps/web/src/app/page.tsx` | như trên + `npm run lint -w @seo/web` |

Lưu ý thứ tự trong cùng wave: T2/T5/T8 đều sửa `competitor-dashboard.tsx` nhưng ở 3 wave khác nhau — bắt buộc tuần tự. T3 và T10 cùng đụng `new-article.tsx` ở wave 1 và 3 — tuần tự. T6 và T11 cùng đụng `workspace.tsx`/`run-view.tsx` ở wave 2 và 4 — tuần tự.

## Rủi ro

- **T2 thay màu hàng loạt** (~80 vị trí trong file 2435 dòng): model rẻ có thể thay thiếu/thừa chuỗi hex hoặc làm hỏng class ghép. Giảm thiểu: ánh xạ từng cặp cụ thể, soát lại bằng grep `#[0-9a-fA-F]{6}` sau task; bắt buộc mở màn `/competitors` ở 768px và 1280px xem lại bằng mắt trước khi nhận.
- **`bg-accent/10`, `bg-surface/70`**: Tailwind v4 trộn màu qua `color-mix` với biến CSS — hoạt động, nhưng nếu trình duyệt cũ không hỗ trợ sẽ mất nền. Chromium/Edge nội bộ chấp nhận được.
- **T5 xóa chọn khi đổi bộ lọc**: người dùng đang chọn dở mà đổi lọc sẽ mất lựa chọn — chủ ý, an toàn hơn duyệt nhầm (B02). Cần ghi vào release note nội bộ.
- **T4 đổi nhãn intent** làm thay đổi nội dung CSV xuất ra (đã cập nhật test). Nếu team có quy trình đọc CSV theo chữ "Transactional" cũ thì phải báo trước.
- **T7 giới hạn 150 vòng poll**: job đồng bộ chậm hơn 5 phút sẽ bị báo lỗi giả dù job vẫn chạy; thông báo đã hướng dẫn kiểm tra lại BE.
- **T8 đổi chữ ký `onFinished`** của `JobProgressBar`: chỉ dùng nội bộ trong cùng file, nhưng nếu sót chỗ gọi nào khác sẽ lỗi type — typecheck bắt được.
- **T9 safeParse**: payload hỏng giờ bị bỏ qua kèm thông báo thay vì ném lỗi; phần viết vẫn reload từ BE nên không mất dữ liệu.
- Chưa chạy dev server để kiểm tra trực quan trong audit này; mọi task UI nên được người thật mở app xác nhận sau khi implement (đặc biệt T2, T8).

## Không làm (đã thấy nhưng cố ý bỏ)

- **Không tách file lớn**: `competitor-dashboard.tsx` (2435 dòng), `draft-editor.tsx` (366 dòng) — chỉ ghi nhận, refactor lớn ngoài phạm vi polish.
- **Không đổi `useLoad`** (`src/lib/use-load.ts`): (a) dữ liệu cũ vẫn hiện khi đổi path (stale flash) — sửa sẽ gây nhấp nháy "Đang tải" mỗi lần sửa từ khóa vì run-view đổi `?v=`; (b) `competitor-dashboard.tsx:179-187` gọi thừa `competitors/runs/0/workspace` khi chưa chọn run — cần thêm tham số skip vào hook, đụng thư viện chung, rủi ro cao hơn lợi ích.
- **Không sửa khớp lỗi theo chuỗi tiếng Việt**: `run-view.tsx:112` (`message.startsWith("Chạy lại sẽ mất")`) và `draft-editor.tsx:107` (`note.startsWith("Không có đoạn nào")`) — muốn bền vững phải thêm mã lỗi vào BE/schema, ngoài phạm vi "không đổi API".
- **Không sửa key index** ở FAQ (`draft-editor.tsx:332`, `outline-editor.tsx:169`), ideas (`ideas.tsx:49`), ảnh (`export-tab.tsx:116`): input controlled nên giá trị không lệch; đổi key sinh id mới là thay đổi hành vi không cần thiết.
- **Không di chuyển `SidePanel`** khỏi `research/[id]/_components` dù `versions-drawer.tsx:7` import chéo màn — đụng nhiều file, để đợt refactor riêng.
- **Không sửa ô "Độ dài" mục dàn ý** (`outline-section.tsx:99`) không cho xóa trắng để gõ lại — sửa đúng cần local state riêng, dễ đổi hành vi autosave; ghi nhận chờ đợt sau.
- **Không đổi font** (Be Vietnam Pro đã là thay thế hợp lý của Poppins-SVN), **không đổi `--danger` sang đỏ brand `#ED2C4F`** (tương phản AA kém hơn), **không đổi bo góc/khoảng cách hàng loạt** theo site công ty (tool nội bộ mật độ thông tin cao hơn).
- **Không thêm dependency**, không thêm thư viện toast/datepicker; `window.confirm/prompt` hiện có giữ nguyên.
- **Không đụng `apps/api`, `apps/writer`, `packages/shared`** (kể cả khi thông báo lỗi BE còn tiếng Anh kỹ thuật — sửa từ phía web như T9/T10 là đủ cho phạm vi này).
- Màn `/rules` nêu trong yêu cầu **không tồn tại** trong `apps/web/src/app` (rule engine ở BE, UI chấm rule là `rule-panel.tsx` trong màn viết bài — đã audit).

## Chưa audit

- `apps/web/src/app/api/*` (route handlers server): mới đọc `api/be/[...path]/route.ts` và `be-proxy` lướt qua; chưa audit sâu `auth/*`.
- `login/page.tsx`, `lib/auth-config.ts`, `lib/session.ts`, `lib/users.ts`, `lib/password.ts`, `lib/sso.ts`, `proxy.ts`: ngoài phạm vi UI chính (auth đang tắt).
- Kiểm thử trực quan trên trình duyệt ở 768/1024/1280px: không chạy dev server trong audit này; các kết luận tràn/cắt dựa trên đọc class và cấu trúc layout.
- Toàn bộ schema `packages/shared` (chỉ đọc các phần liên quan: keyword, writing, competitor round/call, export package).
- `apps/web/src/app/research/[id]/_utils/locations.ts` và `view.test.ts`/`workspace.test.ts` chi tiết: đã đọc util chính, chưa soi từng test.