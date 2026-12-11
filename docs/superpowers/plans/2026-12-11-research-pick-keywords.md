# Chọn từ trong nghiên cứu rồi đi tiếp Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người dùng tick từ ở nhiều cụm của một lượt nghiên cứu, rồi đi tiếp bằng "Nghiên cứu đối thủ" hoặc "Viết bài luôn" (form "Bài mới" điền sẵn), qua một hộp xác nhận chọn từ chính và từ phụ.

**Architecture:** Lựa chọn (`picked`) sống ở `Workspace`, không còn xoá khi đổi cụm. Logic thuần (từ chính mặc định, cảnh báo, query string) nằm trong `_utils/pick-plan.ts` có test. Một component `PickDialog` dùng chung cho hai đường. BE chỉ thêm `secondaryKeywords` vào API tạo lượt đối thủ trực tiếp.

**Tech Stack:** Next.js App Router (React compiler lint), zod trong `packages/shared`, Nest, vitest (web, shared), jest (api).

**Spec:** `docs/superpowers/specs/2026-12-11-research-pick-keywords-design.md`

## Global Constraints

- Tiếng Việt trong UI; không thêm thư viện.
- `ArticleCreateSchema.secondaryKeywords` tối đa 30; từ chính không trùng từ phụ.
- Từ có `effective(status) === "drop"` không được đưa vào bài hay lượt đối thủ.
- Hai nút đi tiếp chỉ bật khi `detail.run.status === "done"` và có ít nhất một từ không bị loại.
- Dùng `callBe` + `jsonBody` (`@/lib/be-client`, `@/lib/use-load`), không `fetch` trực tiếp. Màu dùng class có sẵn (`button`, `primary`, `field`, `card`, `badge`).
- Tablet 768px: thanh dưới xuống dòng, hộp xác nhận cuộn được.
- Không commit nếu người dùng chưa bảo; commit không có dòng Co-Authored-By.

## Review Focus

- Giỏ có từ đã bị loại sau khi tick (status đổi sang drop): hộp xác nhận bỏ chúng và báo số lượng; nếu hết từ thì nút xác nhận tắt.
- Từ chính mặc định không còn trong giỏ (người dùng bỏ tick): chọn lại theo thứ tự ưu tiên, không để trống.
- Hơn 30 từ phụ: chặn nút xác nhận kèm lời nhắc, không cắt ngầm.
- Từ chính đã có lượt đối thủ (`keywordRunId`): chỉ mở lượt cũ, không tạo lượt trùng.
- Query string dài hoặc có ký tự đặc biệt/dấu tiếng Việt: dựng và đọc lại phải đúng từng từ; tham số hỏng thì form để trống chứ không báo lỗi.

---

### Task 1: BE nhận từ phụ khi tạo lượt đối thủ trực tiếp

**Files:**
- Modify: `packages/shared/src/competitor.schema.ts` (`CreateDirectCompetitorRunSchema`, dòng ~110)
- Modify: `apps/api/src/modules/competitor-research/competitor.service.ts` (`createDirect`, dòng ~113)
- Test: `apps/api/src/modules/competitor-research/competitor.controller.spec.ts` (hoặc spec của service nếu đã có test `createDirect`)

**Interfaces:**
- Produces: `CreateDirectCompetitorRun` có thêm `secondaryKeywords: string[]` (mặc định `[]`, tối đa 30, mỗi từ trim, 1–200 ký tự).

- [ ] **Step 1: Viết test (fail)** — `createDirect({ query: "hộp xé mở nhanh", mode: "keyword", secondaryKeywords: ["hộp carton xé mở", "hộp giấy xé mở"] })` trả run có `secondaryKeywords` bằng đúng hai từ đó; `mode: "keyword"` không có `secondaryKeywords` vẫn cho `[]`; `mode: "domain"` với `filterKeyword` vẫn cho `[filterKeyword]` (hành vi cũ, không đổi).
- [ ] **Step 2: Chạy test, thấy fail** — `npx jest src/modules/competitor-research -t createDirect` trong `apps/api`.
- [ ] **Step 3: Sửa schema** — thêm `secondaryKeywords: z.array(z.string().trim().min(1).max(200)).max(30).default([])` vào `CreateDirectCompetitorRunSchema`.
- [ ] **Step 4: Sửa `createDirect`** — khi `input.mode === "keyword"` dùng `input.secondaryKeywords` (bỏ từ trùng từ chính theo `normalizeLsiKey` hoặc so sánh thường); khi `domain` giữ nguyên logic `filterKeyword`.
- [ ] **Step 5: Chạy lại test** — pass; chạy luôn `npx jest src/modules/competitor-research` và `npx vitest run` trong `packages/shared`, `npx tsc --noEmit` trong `apps/api`.

### Task 2: Logic thuần cho giỏ từ

**Files:**
- Create: `apps/web/src/app/research/[id]/_utils/pick-plan.ts`
- Test: `apps/web/src/app/research/[id]/_utils/pick-plan.test.ts`

**Interfaces:**
- Consumes: `KeywordDto`, `ClusterDto`, `RunDetailDto`, `effective` từ `@seo/shared`; `clusterRows` từ `./clusters`; `keywordRunId` từ `@/lib/competitor-handoff`.
- Produces:
  - `type PickPlan = { usable: KeywordDto[]; dropped: KeywordDto[]; focusId: number | null; secondary: KeywordDto[]; warnings: PickWarning[] }`
  - `type PickWarning = { kind: "many_clusters" | "many_intents" | "too_many_secondary" | "has_run"; message: string; runId?: number }`
  - `planPick(detail: RunDetailDto, pickedIds: number[], focusId: number | null, competitors: { id: number; researchMode: string; focusKeyword: string }[]): PickPlan`
  - `writingQuery(plan: { focus: string; secondary: string[]; groupId: number; intent: Intent | null }): string` — trả chuỗi bắt đầu bằng `?` (dùng `URLSearchParams`).
  - `parseWritingQuery(params: URLSearchParams): { focus: string; secondary: string[]; groupId: number | null; intent: Intent | null }` — tham số thiếu/hỏng cho giá trị rỗng/null, không throw.

- [ ] **Step 1: Viết test (fail)**, mỗi ý một `it`:
  - từ chính mặc định = head của cụm nếu head nằm trong giỏ; nếu không, từ có `volume` lớn nhất; nếu không từ nào có volume, từ đầu tiên theo thứ tự `pickedIds`.
  - `focusId` truyền vào mà không còn trong giỏ → chọn lại theo thứ tự trên.
  - từ `drop` nằm trong `dropped`, không vào `usable`/`secondary`.
  - cảnh báo `many_clusters` khi các từ thuộc ≥ 2 cụm; `many_intents` khi intent hiệu lực của các cụm khác nhau; `too_many_secondary` khi > 30 từ phụ; `has_run` kèm `runId` khi `keywordRunId` tìm thấy lượt cho từ chính.
  - `parseWritingQuery(new URLSearchParams(writingQuery(x)))` trả lại đúng `x` với dấu tiếng Việt, dấu `&`, `=`, `#` và 30 từ phụ.
  - `parseWritingQuery` với `groupId=abc`, `intent=lạ` → `groupId: null`, `intent: null`.
- [ ] **Step 2: Chạy, thấy fail** — `npx vitest run "src/app/research/\[id\]/_utils/pick-plan"` trong `apps/web`.
- [ ] **Step 3: Cài `planPick`, `writingQuery`, `parseWritingQuery`.** Intent của một từ = `effective(cluster.intent)` của cụm chứa nó (từ không cụm thì bỏ qua khi so intent). `parseWritingQuery` chỉ chấp nhận `intent` thuộc `IntentSchema`.
- [ ] **Step 4: Chạy lại, pass.**

### Task 3: Hàm tạo lượt đối thủ từ nhiều từ

**Files:**
- Modify: `apps/web/src/lib/competitor-handoff.ts`
- Test: `apps/web/src/lib/competitor-handoff.test.ts` (nếu chưa có, tạo; nếu hàm gọi mạng khó test thì chỉ test phần body gửi đi bằng cách mock `callBe`)

**Interfaces:**
- Produces: `startFromKeywords(focus: string, secondary: string[]): Promise<{ runId: number; jobId: string }>` — `POST competitors/runs/direct` với `{ query: focus, mode: "keyword", secondaryKeywords: secondary }`, rồi `POST competitors/runs/${id}/serp` như `startFromKeyword`.

- [ ] **Step 1: Viết test (fail)** — mock `callBe`; kiểm tra body đầu tiên có đúng `secondaryKeywords`, và kết quả trả `{ runId, jobId }`.
- [ ] **Step 2: Chạy, thấy fail.**
- [ ] **Step 3: Cài `startFromKeywords`**; `startFromKeyword` hiện có giữ nguyên.
- [ ] **Step 4: Chạy lại, pass; `npx tsc --noEmit`.**

### Task 4: Hộp xác nhận và thanh dưới

**Files:**
- Create: `apps/web/src/app/research/[id]/_components/pick-dialog.tsx`
- Modify: `apps/web/src/app/research/[id]/_components/workspace.tsx` (state `picked`, `go`, `patch`, thanh "Đã chọn", dòng ~36, ~66, ~254)

**Interfaces:**
- Consumes: `planPick`, `writingQuery` (Task 2); `startFromKeywords`, `competitorLink` (Task 3); `RunDetailDto`.
- Produces: `PickDialog({ detail, pickedIds, competitors, mode, onClose, onRemove }: { detail: RunDetailDto; pickedIds: number[]; competitors: { id: number; researchMode: string; focusKeyword: string }[]; mode: "competitor" | "writing"; onClose: () => void; onRemove: (id: number) => void })`.

- [ ] **Step 1: `Workspace`** — bỏ `setPicked([])` trong `go`; `picked` giữ qua mọi cụm/bộ lọc. Các nút Giữ, Loại, Chuyển cụm, Đặt làm từ chính vẫn dùng `chosen` (chỉ từ đang hiện). Thêm một hàng "Đã chọn N từ" luôn hiện khi `picked.length > 0` (kể cả khi `chosen` rỗng), có nút "Bỏ chọn tất cả".
- [ ] **Step 2: Thanh dưới** — trái: nút sửa dữ liệu như cũ; phải, nổi hơn: "Nghiên cứu đối thủ" và "Viết bài luôn", `disabled` theo Global Constraints. Mỗi nút mở `PickDialog` với `mode` tương ứng.
- [ ] **Step 3: `PickDialog`** — dialog trong trang (theo kiểu panel có sẵn ở `keyword-panel.tsx` nếu hợp, nếu không dùng thẻ `<dialog>`), có: danh sách từ với nút chọn "từ chính" (radio) và nút gỡ từ phụ; số từ bị loại đã bỏ; danh sách cảnh báo (`has_run` kèm link `competitorLink(runId)` và, ở chế độ competitor, nút chính đổi thành "Mở lượt đã có"); nút xác nhận tắt khi không còn từ hoặc `too_many_secondary`.
  - `mode === "competitor"`: gọi `startFromKeywords(focus, secondary)` rồi `router.push(competitorLink(runId, jobId))`; lỗi hiện bằng `errorMessage` trong dialog.
  - `mode === "writing"`: `router.push("/writing" + writingQuery({ focus, secondary, groupId: detail.run.groupId, intent }))`, với `intent` là intent chung của các cụm nếu tất cả bằng nhau, ngược lại `null`.
  - Sau thành công, gọi `onClose` và xoá giỏ.
- [ ] **Step 4: Kiểm tra** — `npx tsc --noEmit`, `npx eslint "src/app/research"`, `npx vitest run` trong `apps/web`.

### Task 5: Form "Bài mới" nhận dữ liệu điền sẵn

**Files:**
- Modify: `apps/web/src/app/writing/_components/new-article.tsx` (state ban đầu, dòng ~33–38)
- Modify: `apps/web/src/app/writing/page.tsx` (bọc `<Suspense>` nếu dùng `useSearchParams`)

**Interfaces:**
- Consumes: `parseWritingQuery` (Task 2).

- [ ] **Step 1:** Trong `NewArticle` đọc `useSearchParams()`, gọi `parseWritingQuery`, đặt giá trị ban đầu cho `focusKeyword`, `secondaryText` (nối bằng `\n`), `groupId` (nếu có trong danh sách nhóm), `intent`. Tham số hỏng → để như hiện tại.
- [ ] **Step 2:** Bọc `<NewArticle />` trong `<Suspense>` ở `page.tsx` (bắt buộc với `useSearchParams` trong App Router).
- [ ] **Step 3:** Hiện một dòng nhỏ phía trên form khi form được điền sẵn: "Điền sẵn từ nghiên cứu từ khóa. Kiểm tra lại rồi tạo bài." Không tự gửi form.
- [ ] **Step 4: Kiểm tra** — `npx tsc --noEmit`, `npx eslint "src/app/writing"`.

### Task 6: Chạy thử thật

- [ ] **Step 1:** Mở một lượt nghiên cứu đã `done` (ví dụ #30, hoặc tạo lượt mới), tick từ ở hai cụm khác nhau, chuyển cụm và xác nhận giỏ còn nguyên.
- [ ] **Step 2:** "Viết bài luôn" → form "Bài mới" có sẵn từ chính, từ phụ, nhóm, intent; tạo bài được.
- [ ] **Step 3:** "Nghiên cứu đối thủ" → lượt mới có từ phụ; bấm lại với cùng từ chính thì dialog chỉ đề nghị mở lượt cũ.
- [ ] **Step 4:** Thử tick một từ rồi Loại nó: dialog báo số từ bỏ ra. Thử 768px.
- [ ] **Step 5:** Chạy toàn bộ: `npx tsc --noEmit`, `npx eslint src`, `npx vitest run` (web, shared), `npx jest` (api). Báo kết quả thật, kể cả lỗi.
