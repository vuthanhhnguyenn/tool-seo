# Làm lại UI màn Nghiên cứu từ khóa và Viết bài: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Đưa hai màn `/research/[id]` và `/writing/[id]` về kiểu AIKTP (bài liền, điểm ở cột phải, số liệu bấm để lọc), hết lỗi bố cục, chữ giao diện ngắn và tiếng Việt.

**Architecture:** Chỉ đổi lớp trình bày trong `apps/web`. Dữ liệu, API, schema, cách lưu, writer và Nest giữ nguyên. Logic thuần mới (đếm tab, ô số liệu, xem trước Google) nằm trong `_utils` kèm test vitest. Bố cục kiểm bằng một script chạy trong trình duyệt ở 4 bề rộng.

**Tech Stack:** Next.js App Router, Tailwind v4, vitest. Không thêm dependency.

**Spec:** `docs/superpowers/specs/2026-12-11-research-writing-ui-design.md`

## Global Constraints

- Không thêm thư viện soạn thảo. Văn bản mỗi mục vẫn là markdown trong textarea (`DraftSection`).
- Không đổi API, schema shared, route Next, cách lưu, cách writer viết song song.
- Giữ nguyên: viết lại mục, bôi đen nhờ AI sửa (`SelectionMenu`), nhận/bỏ đề xuất (`DiffView`), điền `[CẦN BỔ SUNG]`, tô vàng thông số, gạch chân lỗi (`MarkedText` phải khớp từng dòng với textarea).
- Chữ giao diện: chỉ tiếng Việt; bỏ "Topic Cluster", "Quick Wins", "Long-tail", "Clusters", "Comm"; không tính từ khen ("sạch", "nổi bật", "tiềm năng"); mỗi chú thích tối đa một câu; nút là động từ; không gạch ngang dài, không "không chỉ… mà còn".
- Bề rộng hỗ trợ tối thiểu 768 px. Không hàng nút nào rớt dòng ở 768–1536 px; không vùng cuộn lồng; không tràn ngang.
- Dùng lớp sẵn có (`card`, `badge`, `menu`, `table-scroll`, `button/primary/field` từ `_components/ui`), màu qua biến CSS. Không hard-code màu.
- Một commit duy nhất ở cuối, theo tên người dùng, không thẻ Claude, chỉ khi người dùng bảo. Không commit file không liên quan (`.vscode/`, `a.md`, `docs/bao-cao-*`, `docs/cap-nhat-*`).
- Kiểm trước khi báo xong: `npx vitest run`, `npx tsc --noEmit`, `npx eslint src/app/writing src/app/research src/app/_components` trong `apps/web`.

## Review Focus

- Chữ trong textarea lệch lớp gạch chân sau khi bỏ viền/đệm của khung (chạy xem lỗi gạch chân có còn nằm đúng chữ).
- Cụm tên dài, từ khóa dài, tiêu đề mục dài: không đẩy vỡ hàng nút, mục lục, cột trái; có tên đủ khi rê chuột.
- Bài chưa có bản nháp, bài đang viết (stream), bài có lỗi chặn, bài đã duyệt: thanh trên cùng và cột điểm đều hợp lý ở cả bốn trạng thái.
- Chọn 0, 1, 200 từ trong bảng: thanh thao tác hàng loạt đúng chữ, không rớt dòng, "Đặt làm từ chính" chỉ khi chọn đúng 1 từ.
- Lượt nghiên cứu chưa xong (`status` khác `done`): các nút đối thủ/viết bài bị khóa như cũ.

---

### Task 1: Chữ giao diện và tiện ích đếm (nền cho các task sau)

**Files:**
- Modify: `apps/web/src/app/research/[id]/_utils/research-metrics.ts:187,197,206`
- Modify: `apps/web/src/app/research/[id]/_components/research-overview-panel.tsx:62,94,118,141,153,164,183-187,243`
- Modify: `apps/web/src/app/_components/topic-summary-ui.tsx:23`
- Modify: `apps/web/src/app/research/[id]/_utils/workspace.ts`
- Test: `apps/web/src/app/research/[id]/_utils/workspace.test.ts`, `research-metrics.test.ts`

**Interfaces:**
- Produces: `tileCounts(keywords: KeywordDto[], clusterCount: number): { all: number; review: number; clusters: number; dropped: number }` và `chipCounts(rows: KeywordDto[]): Record<Chip, number>` trong `workspace.ts` (Task 2 dùng).
- Consumes: `inView`, `CHIPS`, `unsure`, `lean` đã có trong `workspace.ts`.

- [ ] **Step 1: Viết test hỏng.** Trong `workspace.test.ts`: `tileCounts` với 6 từ (3 keep, 1 review, 2 drop) và 2 cụm trả `{ all: 4, review: 1, clusters: 2, dropped: 2 }` (`all` = từ không bị loại, đúng như cột "Tất cả từ" hiện tại; xem `inView(k, "all")` để khớp); `chipCounts` đếm đúng số từ khớp từng chip trong `CHIPS`. Trong `research-metrics.test.ts`: chuỗi thành tựu không còn chứa "Quick Wins", "Long-tail", "sạch"; `scopeBadge` là "Cụm đang xem" hoặc "Cả lượt nghiên cứu".
- [ ] **Step 2: Chạy `npx vitest run src/app/research`**. Expected: FAIL (hàm chưa có, chuỗi cũ).
- [ ] **Step 3: Implement** `tileCounts`, `chipCounts` trong `workspace.ts` (dùng lại `inView` và bộ lọc chip hiện có, không viết lại điều kiện). Sửa chữ: "Quick Wins" → "từ dễ làm trước"; "Long-tail" → "từ dài"; "Clusters" → "cụm"; "Topic Cluster" → "Cụm đang xem"; "Comm" → "Thương mại" (đủ chỗ trong biểu đồ thì dùng `INTENT_SHORT` từ `research/_components/labels.ts`); bỏ "sạch", "nổi bật", "tiềm năng": tiêu đề thành "Các cụm lớn nhất", "Điểm cụm". Chú thích mỗi ô một câu có số cụ thể, ví dụ "11 từ đã gom vào 4 cụm".
- [ ] **Step 4: Chạy lại `npx vitest run`**. Expected: PASS toàn bộ.

### Task 2: Màn Nghiên cứu từ khóa

**Files:**
- Create: `apps/web/src/app/research/[id]/_components/stat-tiles.tsx`
- Create: `apps/web/src/app/research/[id]/_components/bulk-bar.tsx`
- Modify: `apps/web/src/app/research/[id]/_components/workspace.tsx` (bảng, tab chip, đầu cụm, thanh đáy, cột trái)
- Modify: `apps/web/src/app/globals.css:409-420` (`.table-scroll` bỏ `max-height` và cuộn riêng; tiêu đề cột dính theo trang)
- Test: render thuần không cần; logic đã test ở Task 1.

**Interfaces:**
- Consumes: `tileCounts`, `chipCounts` (Task 1); `View`, `show(view)` từ props `Workspace`.
- Produces: `StatTiles({ counts, view, show })`, `BulkBar(props)` (nội bộ màn này).

- [ ] **Step 1: Viết `StatTiles`**: 4 nút `Tất cả từ` · `Cần xem` · `Cụm` · `Đã loại`, số to, bấm gọi `show("all" | "review" | "drop")`; ô `Cụm` chọn cụm đầu tiên. Ô đang chọn `aria-pressed` và viền đậm. Đặt trên cùng cột phải của `Workspace`, thay khối tab trùng chức năng.
- [ ] **Step 2: Tab chip có số đếm**: thay hàng `CHIPS.map(...)` bằng các nút dạng tab hiện "tên + số" lấy từ `chipCounts(rows)`; giữ `aria-pressed` và `title={hint}`.
- [ ] **Step 3: Bảng dùng cuộn của trang**: bỏ `max-h` trong `.table-scroll`, giữ `overflow-x:auto` cho bề ngang; `thead th` giữ `position: sticky` với `top` bằng chiều cao thanh dính của trang nếu có (không có thì `top: 0`). Cột `Lượt tìm` và `Ghi chú` đặt `width` cố định, số căn phải, ô căn giữa theo chiều dọc.
- [ ] **Step 4: `BulkBar` một hàng**: thay khối `sticky bottom-0` ở `workspace.tsx:257-298`. Thứ tự: `Đã chọn n` · `Giữ` · `Loại` · `<details className="menu">` "Thêm" (chuyển sang cụm, đặt làm từ chính khi `chosen.length === 1`, bỏ chọn tất cả) · bên phải `Nghiên cứu đối thủ` · `Viết bài luôn` (primary). Dùng `flex-nowrap` và `whitespace-nowrap`; điều kiện khóa nút giữ y như cũ (`detail.run.status !== "done"`, `chosen.length === 0`, `sending`).
- [ ] **Step 5: Đầu cụm** (`ClusterHead`): nút chính `Viết bài cho cụm này` (mở `PickDialog` mode `writing` với từ của cụm, như "Viết bài luôn" sau khi chọn tất cả từ cụm; dùng `setPickMode("writing")` sau `setPicked(current.members.map(k => k.id))`); `Sửa cụm`, `Gộp vào…`, `CompetitorButton` vào menu "Thêm". Giữ dòng lý do AI nếu `ClusterDto` có trường lý do (xem `cluster.reason`/`flagReason` ở shared; nếu không có thì bỏ dòng, không bịa).
- [ ] **Step 6a: Dock**: `BulkBar` gắn đáy khung trang (`sticky bottom-0` trong cột nội dung) và bảng có `padding-bottom` bằng chiều cao dock. Cột `Lượt tìm`, `Ghi chú` dùng `tabular-nums text-right`. Hàng từ hiện nhãn nguồn AI và trạng thái duyệt (dùng `NOT_SEEN` và `status.ai` có sẵn).
- [ ] **Step 6: Cột trái**: `NavItem` một dòng, `truncate`, `title={label}`; bỏ `max-h-[75vh] overflow-y-auto`, dùng `lg:sticky lg:top-4` và để trang cuộn.
- [ ] **Step 7: Chạy** `npx tsc --noEmit` và `npx eslint src/app/research`. Expected: sạch. Mở `/research/31`, chọn 1 và 29 từ ở 768/1024/1280 px, thanh đáy một hàng.

### Task 3: Thanh trên cùng của bài viết

**Files:**
- Create: `apps/web/src/app/writing/[id]/_components/article-bar.tsx`
- Modify: `apps/web/src/app/writing/[id]/_components/article-header.tsx`
- Modify: `apps/web/src/app/writing/[id]/_components/draft-editor.tsx:468-563` (khối nút đầu `section.card`)
- Modify: `apps/web/src/app/writing/[id]/_components/editor.tsx` nếu nó chứa header
- Test: `apps/web/src/app/writing/[id]/_utils/steps.test.ts` (chỉ nếu đổi `steps.ts`)

**Interfaces:**
- Produces: `ArticleBar({ detail, tab, progress, openStep, openHistory, actions })` dính đầu trang (`sticky top-0 z-20`), `actions` là các nút của bước hiện tại (do `DraftEditor`/`OutlineEditor` truyền vào).

- [ ] **Step 1:** `ArticleBar` hiển thị: `← Danh sách bài` · từ khóa chính · "Bản nháp · 1.046 từ · 6 mục · 4 FAQ" · dòng ý định (đã có) bên trái; nhóm `actions` + `Thao tác khác` bên phải; dưới cùng một hàng thanh bước (`ol.steps`) gọn. Tiến độ viết (progress) là thanh mảnh dưới thanh bar.
- [ ] **Step 2:** Chuyển các nút trong `draft-editor.tsx` (AI sửa lỗi chặn, Rà lại cả bài, Kiểm tra SEO ở màn nhỏ, menu Thêm, Dừng, trạng thái lưu) thành `actions` truyền lên `ArticleBar`; thông điệp `fixStream`/lỗi giữ dưới thanh dưới dạng một dải mỏng. Nút phụ dồn vào menu `Thêm` khi hẹp (dùng `hidden md:inline-flex` cho nút phụ và mục tương ứng trong menu `md:hidden`).
- [ ] **Step 3:** Thanh bước: giữ `articleSteps` nguyên. Bước đang mở là vòng tròn rỗng có số, đã xong là dấu tích; đây là hành vi đúng (spec cũ ghi là lỗi, không phải lỗi), không đổi.
- [ ] **Step 4:** `npx tsc --noEmit`, `npx vitest run src/app/writing`. Expected: sạch, test cũ vẫn xanh.

### Task 4: Thân bài liền, xem trước Google, mục lục

**Files:**
- Create: `apps/web/src/app/writing/[id]/_utils/google-preview.ts` và `google-preview.test.ts`
- Create: `apps/web/src/app/writing/[id]/_components/google-preview.tsx`
- Modify: `apps/web/src/app/writing/[id]/_components/draft-section.tsx` (bỏ `card`/huy hiệu H, thanh hover)
- Modify: `apps/web/src/app/writing/[id]/_components/draft-editor.tsx:565-686` (bố cục thân bài, khung SEO, FAQ)
- Modify: `apps/web/src/app/writing/[id]/_components/section-nav.tsx`

**Interfaces:**
- Produces: `googlePreview({ title, meta, slug, host }: { title: string; meta: string; slug: string; host: string }): { title: string; url: string; meta: string }` — cắt title ở 60 ký tự và meta ở 160, thêm "…" khi cắt; `url` = `host › slug`.

- [ ] **Step 1 (test hỏng):** `google-preview.test.ts`: title 70 ký tự → 59 ký tự + "…"; meta ≤160 giữ nguyên; slug rỗng → `url` chỉ có host; không cắt giữa từ tiếng Việt có dấu (đếm theo `Array.from`).
- [ ] **Step 2:** `npx vitest run src/app/writing/[id]/_utils/google-preview.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `googlePreview`; `GooglePreview` component vẽ kiểu kết quả Google (title xanh, url, meta xám) và nút `Sửa` mở ra các ô Title SEO / Meta / Slug / H1 hiện có (giữ nguyên `Counter`, `Ideas`, nhãn). Host lấy từ `NEXT_PUBLIC_SITE_HOST` nếu có, không thì "hupuna.com" (dùng hằng số có sẵn nếu repo đã có; grep `hupuna.com` trước, không thêm hằng mới nếu đã có).
- [ ] **Step 4:** `DraftSection`: bỏ lớp `card`; heading hiện đúng cỡ (`h2` 1.5rem, `h3` 1.25rem, theo `badge`), sapo không heading; textarea `border-transparent bg-transparent` và hiện viền nhạt khi `:hover`/`:focus-within`; `MarkedText` dùng đúng cùng class kích thước/đệm với textarea (giữ một nguồn class `TEXT_BOX` dùng chung để không lệch). Thanh `Viết lại mục` · `Nhờ AI sửa` · số từ nổi ở góc phải trên mục, hiện khi `group-hover` hoặc `focus-within`; trên cảm ứng luôn hiện. Đề xuất (diff) giữ dưới mục trong khung xám nhạt. **Lỗi của mục đổi từ dòng dài thành tag nhỏ** (mã luật, ví dụ `WR-23`) ở cuối mục; rê chuột hoặc focus hiện lời nhắn đầy đủ cùng `AI sửa` / `Cho qua` (popover `role="tooltip"`, mở được bằng bàn phím); chỉ lỗi mức H có dải đỏ mảnh hiện sẵn. Gạch chân chữ liên quan giữ nguyên.
- [ ] **Step 5:** `draft-editor.tsx`: bọc cả sapo + mục + FAQ trong một khối trắng rộng, đệm rộng; FAQ cùng kiểu chữ (câu hỏi in đậm, trả lời ngay dưới, nút `Xóa`, `Thêm câu hỏi`). Mục chưa tới lượt khi đang stream hiện chữ xám "Chờ viết".
- [ ] **Step 6:** `SectionNav`: `truncate` một dòng, `title={label}`, chấm đỏ/cam thay cho huy hiệu "n lỗi"/"n gợi ý" (vẫn có `aria-label` đọc số); ≥1280 px cột trái 12rem dính; 1024–1279 thu thành nút "Mục lục" (`details.menu`).
- [ ] **Step 7:** Mở `/writing/19`, bấm sửa một mục: gạch chân lỗi vẫn nằm đúng chữ ở 1280 và 768 px (chụp màn hình so sánh). `npx tsc --noEmit`, `npx vitest run`. Expected: sạch.

### Task 5: Cột điểm không cuộn riêng

**Files:**
- Modify: `apps/web/src/app/writing/[id]/_components/score-panel.tsx`
- Modify: `apps/web/src/app/writing/[id]/_components/seo-panel.tsx`, `rule-panel.tsx`, `keyword-list.tsx` (thu/xổ theo nhóm)
- Modify: `apps/web/src/app/writing/[id]/_components/draft-editor.tsx:688-702` (bỏ `max-h … overflow-y-auto` của bọc cột)

- [ ] **Step 1:** Cột điểm: đồng hồ + 4 thanh nhóm (Onpage, Từ khóa, Lỗi chặn, Gợi ý) luôn hiện; `Tiêu chí onpage`, `Từ khóa`, `Quy tắc` là `<details>` xổ ra được, mặc định mở nhóm đang có lỗi chặn, thu phần còn lại. Cột dính `sticky top-[chiều cao article-bar + 1rem]` và không đặt `max-h`/`overflow-y`; nếu nội dung cao hơn màn hình thì để các `<details>` tự thu, không thêm thanh cuộn.
- [ ] **Step 1b:** Bấm một dòng tiêu chí onpage hoặc từ khóa thì cuộn tới mục liên quan trong bài (dùng cơ chế nhảy đang có của từ khóa; tiêu chí không gắn mục thì cuộn tới đầu bài).
- [ ] **Step 2:** Dưới 1280 px cột điểm ẩn, nút `Điểm SEO` trên `ArticleBar` mở `SidePanel` như hiện nay (giữ nguyên).
- [ ] **Step 3:** `npx tsc --noEmit`, `npx eslint src/app/writing`, `npx vitest run`. Expected: sạch.

### Task 6: Quét lỗi bố cục và duyệt chữ

**Files:**
- Create: `apps/web/scripts/layout-audit.js` (chỉ để dán vào trình duyệt, không import vào app)
- Modify: các file ở Task 2–5 nếu script báo lỗi

- [ ] **Step 1:** Viết `layout-audit.js`: trả về JSON `{ overflow: [], wrapped: [], nestedScroll: [], clipped: [] }`. `overflow`: phần tử có `scrollWidth > clientWidth + 1` mà không có `overflow-x: auto|scroll`. `wrapped`: cha `display:flex` có các con nút (`button, a, summary`) với `offsetTop` khác nhau. `nestedScroll`: phần tử `overflow-y: auto|scroll` có `scrollHeight > clientHeight` và nằm trong trang cuộn được (`document.scrollingElement`). `clipped`: phần tử `text-overflow: ellipsis` đang cắt (`scrollWidth > clientWidth`) mà thiếu `title`.
- [ ] **Step 2:** Với từng bề rộng 768, 1024, 1280, 1536 (`resize_window`) và từng trang: `/research/31` (chọn 1 từ và chọn tất cả), `/writing/19` (bước Viết, có lỗi chặn): chạy script bằng `javascript_tool`, ghi kết quả. Expected: bốn mảng rỗng, hoặc mỗi mục còn lại có lý do ghi trong sổ.
- [ ] **Step 3:** Sửa mọi mục script báo rồi chạy lại đến khi rỗng.
- [ ] **Step 3b:** Kiểm gạch chân: chọn một mục có lỗi, so ảnh chụp ở 768 và 1280 px: dấu nằm đúng chữ, không lệch dòng.
- [ ] **Step 3c:** Số trong bảng và điểm số dùng `tabular-nums`; tên dài bị cắt đều có `title`.
- [ ] **Step 4:** Duyệt chữ: `grep -rnE "Topic|Quick|Long-tail|Cluster|Comm\b|sạch|nổi bật|tiềm năng|tối ưu" apps/web/src/app/research apps/web/src/app/writing apps/web/src/app/_components` không còn chuỗi hiển thị nào trúng (comment code được bỏ qua). Đọc lại mọi tiêu đề, chú thích, trạng thái rỗng, thông báo ở hai màn theo quy tắc chữ trong Global Constraints và sửa.
- [ ] **Step 5:** Chạy bộ kiểm cuối: `npx vitest run`, `npx tsc --noEmit`, `npx eslint src/app/writing src/app/research src/app/_components`. Expected: tất cả xanh. Chụp ảnh hai màn ở 1280 px để người dùng xem.
