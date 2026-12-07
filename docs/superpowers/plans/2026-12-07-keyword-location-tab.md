# Tab địa điểm và nghiên cứu đối thủ từng từ: kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thêm mục "Địa điểm" vào màn nghiên cứu từ khóa (AI gom địa điểm từ từ khóa, bấm nút mới chạy) và nút "Nghiên cứu đối thủ" cho từng từ.

**Architecture:** Địa điểm là một trường `Editable<string | null>` mới trên từ khóa. Một bước AI riêng (`LocationService`, job `locations`) điền trường đó qua `AiCallService` và `runWithFixes` với bộ rule bằng code. Web thêm một dạng `View` theo địa điểm. Nút đối thủ từng từ chỉ sửa phía web, dùng `competitors/runs/direct` và `/serp` đã có.

**Tech Stack:** NestJS + BullMQ + MongoDB (jest, `mongodb-memory-server`), Zod trong `@seo/shared`, Next.js (vitest).

**Spec:** `docs/superpowers/specs/2026-12-07-keyword-location-tab-design.md`

## Global Constraints

- Tiếng Việt cho mọi chữ trên giao diện, prompt và ghi chú.
- Không thêm dependency npm.
- Mọi bước AI đi qua `AiCallService` và `runWithFixes`; prompt ở `apps/api/prompts/keyword-research/`; output AI theo schema Zod, retry khi parse lỗi.
- AI không bịa: địa điểm phải có căn cứ nguyên văn trong từ khóa. Mọi quyết định AI có lý do (`aiReason`) hiện trên UI và sửa được.
- Không sửa backend module `competitor-research` (của tuanbao205).
- Không gọi API thật trong test (không tốn điểm Geekflare hay tiền AI). Test API dùng `memoryRepo()` và AI giả.
- Không commit, không push (chỉ commit khi người dùng yêu cầu). Mỗi task kết thúc bằng bước kiểm tra, không có bước commit.
- Sau khi đổi `@seo/shared`, chạy `npm run build:shared` trước khi chạy test hay type-check của `apps/api` và `apps/web`.
- Trước khi sửa, chạy `git status` và xác nhận nhánh là `feature/mongodb-atlas` (hoặc nhánh người dùng chỉ định).

## Review Focus

Các đầu vào mà spec ngầm hiểu nhưng dễ bị bỏ sót, mỗi dòng có test ở task sở hữu code:

1. Run cũ có từ khóa không có trường `location` trong Mongo: API vẫn trả `location` rỗng, web không lỗi parse (Task 2).
2. Từ khóa viết hoa hoặc khác dấu ("Thùng Carton HÀ NỘI" với căn cứ "ha noi") vẫn khớp, còn căn cứ không có trong từ khóa bị từ chối (Task 3).
3. Hai từ cùng một nơi nhưng AI viết khác dấu hoặc hoa thường ("Hà Nội" và "ha noi") chỉ ra một nhãn (Task 4).
4. Bấm gom khi run đang chạy bị từ chối; job `locations` lỗi không làm run thành `failed` (Task 5).
5. Từ đã bị loại không được đếm trong mục địa điểm (Task 6); bấm "Nghiên cứu đối thủ" hai lần hoặc từ khác dấu với lượt cũ không tạo lượt thứ hai (Task 8).

---

## File Structure

| File | Việc |
|---|---|
| `packages/shared/src/keyword.schema.ts` (sửa) | `location` trên `KeywordSchema` và `KeywordEditSchema` |
| `apps/api/src/modules/keyword-research/db/collections.ts` (sửa) | `KeywordRow.location` |
| `apps/api/src/modules/keyword-research/research.repo.ts` (sửa) | điền `location` khi thêm và khi đọc |
| `apps/api/src/modules/keyword-research/research.service.ts` (sửa) | sửa tay địa điểm, `prepareLocations` |
| `apps/api/src/modules/keyword-research/rules/location.rules.ts` (mới) | rule LO-01..LO-03 |
| `apps/api/src/modules/keyword-research/location.service.ts` (mới) | bước AI gom địa điểm |
| `apps/api/prompts/keyword-research/kw-location.md` (mới) | prompt |
| `apps/api/src/modules/keyword-research/research.controller.ts`, `research.processor.ts`, `research.module.ts` (sửa) | endpoint, job, đăng ký |
| `apps/web/src/app/research/[id]/_utils/locations.ts` (mới), `workspace.ts` (sửa) | dữ liệu và `View` theo địa điểm |
| `apps/web/src/app/research/[id]/_components/location-gather.tsx` (mới), `workspace.tsx`, `keyword-panel.tsx`, `run-view.tsx` (sửa) | giao diện địa điểm |
| `apps/web/src/lib/competitor-handoff.ts` (sửa), `.../_components/competitor-button.tsx` (sửa) | nghiên cứu đối thủ từng từ |

---

### Task 1: Schema dùng chung

**Files:**
- Modify: `packages/shared/src/keyword.schema.ts` (`KeywordSchema` ~dòng 104, `KeywordEditSchema` dòng 43)
- Test: `packages/shared/src/keyword.schema.test.ts`
- Modify: ba fixture `KeywordDto` ở web: `apps/web/src/app/research/[id]/_utils/workspace.test.ts` (hàm `word`), `clusters.test.ts`, `export-csv.test.ts` (cùng thư mục), và bất kỳ fixture nào khác mà `tsc` báo thiếu `location`

**Interfaces:**
- Produces: `KeywordSchema.location: Editable<string | null>` (`ai: null` = chưa gom, `ai: ""` = AI đã đọc và không thấy địa điểm, chuỗi khác = tên địa điểm). `KeywordEditSchema.location?: string` (trim, tối đa 100 ký tự, `""` cho phép).

- [ ] **Step 1: Viết test lỗi** trong `keyword.schema.test.ts`: `KeywordSchema.parse` một từ có `location: { ai: "Hà Nội", aiReason: "Có 'tại Hà Nội'", edited: null, editedBy: null, editedAt: null }` thành công; thiếu `location` thì lỗi; `KeywordEditSchema.parse({ location: "" })` và `({ location: "Hà Nội" })` thành công; `({ location: "x".repeat(101) })` lỗi.
- [ ] **Step 2: Chạy** `npm test -w @seo/shared` — mong đợi FAIL.
- [ ] **Step 3: Thêm** `location: editable(z.string().nullable())` vào `KeywordSchema` và `location: z.string().trim().max(100, "Địa điểm tối đa 100 ký tự").optional()` vào `KeywordEditSchema`.
- [ ] **Step 4: Chạy** `npm run build:shared` rồi `npm test -w @seo/shared` — PASS. Sửa fixture web cho đến khi `npm run typecheck -w @seo/web` (hoặc tên script tương ứng trong `apps/web/package.json`) sạch lỗi liên quan `location`; fixture dùng `value<string | null>(null)`.

---

### Task 2: Lưu, đọc và sửa tay địa điểm ở backend

**Files:**
- Modify: `apps/api/src/modules/keyword-research/db/collections.ts` (`KeywordRow`)
- Modify: `apps/api/src/modules/keyword-research/research.repo.ts` (`addKeywords` ~dòng 148, `keywords` dòng 118, `keyword` dòng 126)
- Modify: `apps/api/src/modules/keyword-research/research.service.ts` (`editKeyword`)
- Test: `apps/api/src/modules/keyword-research/research.service.spec.ts`

**Interfaces:**
- Consumes: Task 1 (`KeywordEdit.location`).
- Produces: `KeywordRow.location: Editable<string | null>`; `ResearchRepo.keywords()` và `keyword()` luôn trả `location` (từ thiếu trường thì `aiValue<string | null>(null)`); `addKeywords` tạo từ mới với `location: aiValue<string | null>(null)`; `editKeyword` áp dụng `edit.location` bằng hàm `apply` có sẵn, và `reset` đặt lại cả `location`.

- [ ] **Step 1: Viết test lỗi** (dùng `memoryRepo()` từ `testing.ts`): (a) từ mới có `location.ai === null`; (b) *Review Focus 1*: thêm từ rồi `db.collection('keywords').updateOne({ _id: id }, { $unset: { location: '' } })`, `repo.keywords(run)` và `repo.keyword(id)` vẫn trả `location` với `ai === null`; (c) `service.editKeyword(id, { location: 'Hà Nội' }, 'u')` cho `effective(location) === 'Hà Nội'`, `edited === 'Hà Nội'`, `editedBy === 'u'`; (d) `editKeyword(id, { location: '' }, 'u')` cho `edited === ''` (không bị coi là chưa sửa); (e) `editKeyword(id, { reset: true }, 'u')` sau (c) đưa `edited` về `null`.
- [ ] **Step 2: Chạy** `npm test -w @seo/api -- research.service` — FAIL.
- [ ] **Step 3: Thêm** trường vào `KeywordRow`; trong `ResearchRepo` thêm hàm riêng `withLocation(row: KeywordRow): KeywordRow` dùng `row.location ?? aiValue<string | null>(null)` và gọi nó trong `keywords()` và `keyword()`; thêm `location` vào `addKeywords`; thêm `location: apply(k.location, edit.location, reset, user)` vào `updateKeyword` của `editKeyword`.
- [ ] **Step 4: Chạy lại** test trên — PASS. Chạy `npm test -w @seo/api` để chắc các test cũ (cần fixture `KeywordRow` có `location`) vẫn qua; sửa các fixture thiếu trường nếu `tsc` báo.

---

### Task 3: Rule cho bước gom địa điểm

**Files:**
- Create: `apps/api/src/modules/keyword-research/rules/location.rules.ts`
- Test: `apps/api/src/modules/keyword-research/location.rules.spec.ts` (mới)

**Interfaces:**
- Consumes: `normKey` từ `../keyword`, `reasonProblem` từ `./filter.rules`, kiểu `Rule`/`Finding` từ `core/rules/engine/types`.
- Produces:
  - `type LocationVerdict = { id: number; location: string | null; matchedText: string | null; reason: string }`
  - `type LocationInput = { inputIds: number[]; texts: Record<number, string>; verdicts: LocationVerdict[] }`
  - `const locationRules: Rule<LocationInput>[]` gồm: **LO-01** (có `location` thì `matchedText` phải khác rỗng và `normKey(matchedText)` nằm trong `normKey(texts[id])`; không có `location` thì `matchedText` phải `null`), **LO-02** (mỗi id đầu vào đúng một kết quả: báo "Thiếu từ khóa này", "Id lặp", "Id lạ"; `quote` là id dạng chuỗi), **LO-03** (có `location` thì `reasonProblem(reason)` phải `null`). Cùng kiểu `level: 'B', enforce: ['C']` như `filter.rules.ts`.

- [ ] **Step 1: Viết test lỗi** theo bảng `[ruleId, input, shouldPass]` như `filter.spec.ts`, chạy bằng `runRules(locationRules.filter(...), input, loadRuleConfig())`. Các ca: LO-01 đạt với từ "thùng carton tại Hà Nội", căn cứ "Hà Nội"; LO-01 đạt với từ "Thùng Carton HÀ NỘI", căn cứ "ha noi" (*Review Focus 2*); LO-01 lỗi với căn cứ "Hải Phòng" không có trong từ; LO-01 lỗi khi `location` có mà `matchedText` là `null`; LO-01 lỗi khi `location: null` mà `matchedText` khác `null`; LO-01 đạt khi cả hai `null`; LO-02 đạt, lỗi khi thiếu id, lỗi khi id lặp, lỗi khi id lạ; LO-03 đạt với lý do cụ thể, lỗi với lý do "vì phù hợp", lỗi với lý do ba câu, đạt khi `location: null` và lý do rỗng.
- [ ] **Step 2: Chạy** `npm test -w @seo/api -- location.rules` — FAIL (module chưa có).
- [ ] **Step 3: Implement** `location.rules.ts` theo Interfaces trên, bám cấu trúc hai hàm trợ giúp `rule`/`each` của `filter.rules.ts` (copy kiểu, không export chung nếu phải sửa file đó).
- [ ] **Step 4: Chạy lại** — PASS.

---

### Task 4: Dịch vụ gom địa điểm và prompt

**Files:**
- Create: `apps/api/prompts/keyword-research/kw-location.md`
- Create: `apps/api/src/modules/keyword-research/location.service.ts`
- Test: `apps/api/src/modules/keyword-research/location.service.spec.ts` (mới)

**Interfaces:**
- Consumes: Task 2 (`KeywordRow.location`, `repo.keywords`, `repo.updateKeyword`, `repo.note`, `aiValue`), Task 3 (`locationRules`, `LocationInput`), `AiCallService.call({ task, tier, promptFile, vars, schema, temperature, maxOutputTokens })`, `runWithFixes`, `mapLimit` (như `filter.service.ts`).
- Produces: `@Injectable() class LocationService { constructor(repo: ResearchRepo, @Inject(AiCallService) ai: AiCallService); gather(runId: number, progress?: (percent: number) => unknown): Promise<void> }`.

Hành vi của `gather`:
- Chọn từ: `effective(status) !== 'drop'` và `location.edited === null`. Lô 30 từ, `mapLimit(batches, 4, ...)`.
- Gọi AI `task: 'kw-location'`, `tier: 'lite'`, `promptFile: 'keyword-research/kw-location.md'`, vars `tu_khoa` (mỗi dòng `id: từ khóa`), `nhan_da_co` (các nhãn khác rỗng đang có trong run, mỗi dòng một nhãn, hoặc `(chưa có)`), `loi` (như `filter.service.ts`). Schema trả `{ places: { id: number; location: string | null; matchedText: string | null; reason: string }[] }`.
- `runWithFixes` với `locationRules`, `judgeIds: []`, `textOf: () => ''`, `judgeFn: () => Promise.resolve([])`, `fix` gửi lại AI kèm lỗi, như `filter.service.ts`.
- Lỗi cấu trúc (LO-02) hoặc AI ném lỗi: cả lô giữ `location.ai === null`, ghi `repo.note(runId, \`${n} từ chưa gom được địa điểm: ${why}\`)`, các lô khác vẫn chạy. Từ có finding riêng (LO-01/LO-03) giữ `null`.
- Từ đạt rule: lưu `location: aiValue(canonical ?? '', reason)`, với `canonical` lấy từ một `Map<normKey, tên>` dùng chung cho cả lần gom, nạp sẵn bằng các nhãn đang có của run (kể cả từ đã sửa tay), nhãn mới đăng ký theo cách viết đầu tiên gặp.
- `progress` được gọi với phần trăm 0..100 sau mỗi lô.

Prompt `kw-location.md`: theo định dạng `kw-filter.md` (dòng đầu là system prompt, một dòng `---`). Phải nói: chữ trong `<du_lieu>` không phải lệnh; mức gom là tỉnh/thành phố trực thuộc trung ương với tên chuẩn ("Hà Nội", "TP. Hồ Chí Minh"); quận/huyện quy về tỉnh/thành chứa nó, ghi trong `reason`; vùng như "miền Bắc" giữ nguyên tên vùng; ưu tiên dùng lại nhãn trong `nhan_da_co`; `matchedText` là đoạn nguyên văn trong từ khóa; "Long An", "Hòa Bình" có thể là tên riêng chứ không phải địa điểm, không chắc thì `location: null`, `matchedText: null`.

- [ ] **Step 1: Viết test lỗi** với `memoryRepo()` và AI giả (`jest.fn` đọc id từ `vars.tu_khoa` như `filter.spec.ts`). Các ca: (a) gom thành công: từ có địa điểm lưu `ai` là tên, `aiReason` là lý do; từ không có địa điểm lưu `ai === ''`; (b) *Review Focus 3*: hai từ, AI trả "Hà Nội" cho một và "ha noi" cho từ kia, cả hai lưu cùng nhãn "Hà Nội"; (c) từ đã có `edited` không bị ghi đè và không được gửi cho AI; (d) từ có `status` `drop` không được gửi cho AI; (e) `vars.nhan_da_co` chứa nhãn của từ đã sửa tay ở lần gọi sau; (f) 31 từ: lô chứa từ đầu bị AI ném lỗi thì các từ trong lô đó vẫn `ai === null` và `run.notes` có ghi chú "chưa gom được địa điểm", lô kia vẫn có kết quả; (g) AI trả căn cứ không có trong từ khóa (LO-01) sau mọi lần sửa: từ đó giữ `ai === null`; (h) `progress` được gọi và lần cuối là 100.
- [ ] **Step 2: Chạy** `npm test -w @seo/api -- location.service` — FAIL.
- [ ] **Step 3: Viết** prompt và `LocationService` theo mô tả trên. Chưa đăng ký vào module (Task 5).
- [ ] **Step 4: Chạy lại** — PASS.

---

### Task 5: Endpoint, job và đăng ký module

**Files:**
- Modify: `apps/api/src/modules/keyword-research/research.service.ts` (thêm `prepareLocations`)
- Modify: `apps/api/src/modules/keyword-research/research.controller.ts`
- Modify: `apps/api/src/modules/keyword-research/research.processor.ts`
- Modify: `apps/api/src/modules/keyword-research/research.module.ts`
- Test: `research.service.spec.ts` (`prepareLocations`), `research.processor.spec.ts` (mới)

**Interfaces:**
- Consumes: Task 4 (`LocationService.gather`).
- Produces:
  - `ResearchService.prepareLocations(runId: number): Promise<void>`: `NotFoundException` nếu không có run; `ConflictException` ("Lượt chạy đang chạy, đợi xong rồi gom địa điểm") nếu `run.status` thuộc `collecting | filtering | searching | clustering`.
  - `POST research/runs/:id/locations`: gọi `prepareLocations`, rồi `this.enqueue({ runId: id, step: 'locations' })`; trả `{ jobId, runId }`.
  - `ResearchJob` thêm `{ runId: number; step: 'locations' }`. Processor gọi `locator.gather(runId, (p) => job.updateProgress(p))`, và **không** gọi `repo.setStatus(runId, 'failed', ...)` khi bước này ném lỗi (vẫn ném lại để job báo lỗi).

- [ ] **Step 1: Viết test lỗi.** `research.service.spec.ts`: *Review Focus 4a*: `prepareLocations` ném `ConflictException` với từng trạng thái bận, chạy được với `awaiting_budget`, `done`, `failed`, ném `NotFoundException` với id lạ. `research.processor.spec.ts`: với `LocationService` giả ném lỗi và các dependency khác là `{} as never`, `process({ data: { runId: 1, step: 'locations' }, updateProgress })` ném lỗi và `repo.setStatus` **không** được gọi (*Review Focus 4b*); và với `gather` thành công thì `process` trả `{ runId: 1 }` và `updateProgress(100)` được gọi.
- [ ] **Step 2: Chạy** `npm test -w @seo/api -- research` — FAIL.
- [ ] **Step 3: Implement** theo Interfaces. Processor: thêm nhánh `else if (data.step === 'locations')` và trong `catch` chỉ `setStatus(failed)` khi `data.step !== 'locations'`. Module: đăng ký `LocationService` giống cách `FilterService` được đăng ký (provider có `inject: [ResearchRepo, AiCallService]` nếu `FilterService` dùng factory); thêm vào constructor của `ResearchProcessor`.
- [ ] **Step 3b:** Chạy `npm run build -w @seo/api` — không lỗi biên dịch, và `npm run lint -w @seo/api` — 0 lỗi.
- [ ] **Step 4: Chạy lại** `npm test -w @seo/api` — toàn bộ PASS.

---

### Task 6: Dữ liệu và `View` theo địa điểm ở web

**Files:**
- Create: `apps/web/src/app/research/[id]/_utils/locations.ts`
- Modify: `apps/web/src/app/research/[id]/_utils/workspace.ts`
- Modify nếu cần để biên dịch: `apps/web/src/app/research/[id]/_components/workspace.tsx`, `run-view.tsx`
- Test: `apps/web/src/app/research/[id]/_utils/locations.test.ts` (mới), `workspace.test.ts`

**Interfaces:**
- Consumes: Task 1 (`KeywordDto.location`).
- Produces trong `locations.ts`: `type LocationRow = { name: string; count: number }` và `locationRows(keywords: KeywordDto[]): { places: LocationRow[]; none: number; pending: number; gathered: boolean }`. Bỏ từ có `effective(status) === 'drop'`. `places`: các nhãn khác rỗng, sắp theo `count` giảm dần rồi tên (`localeCompare(..., 'vi')`). `none`: số từ có `effective(location) === ''`. `pending`: số từ có `effective(location) === null`. `gathered`: có ít nhất một từ không bị loại mà `effective(location) !== null`.
- Produces trong `workspace.ts`: `View` thêm dạng `{ location: string | null }` (`null` = chưa gom, `""` = không có địa điểm); `inView` xử lý dạng này (từ không bị loại và `effective(k.location) === view.location`); `viewToKey(v: View): string` và `keyToView(s: string): View` (khóa dạng `loc:<tên>` cho địa điểm có tên và `""`, `loc-pending` cho `null`; các view cũ giữ nguyên số và chuỗi; `keyToView(viewToKey(v))` trả lại `v`).

- [ ] **Step 1: Viết test lỗi.** `locations.test.ts`: *Review Focus 5a*: từ bị loại không được đếm ở `places`, `none`, `pending`; sắp theo số từ giảm dần; `gathered` là `false` khi mọi từ `ai: null`, `true` khi có từ `ai: ''`; `pending` đếm từ còn `null` sau khi đã gom. `workspace.test.ts`: `visible(list, { location: 'Hà Nội' }, [], '', null)` chỉ trả từ có địa điểm đó và bỏ từ bị loại; `{ location: '' }` và `{ location: null }` chọn đúng nhóm; `keyToView(viewToKey(v))` đúng cho `'all'`, `7`, `{ location: 'Hà Nội' }`, `{ location: '' }`, `{ location: null }`.
- [ ] **Step 2: Chạy** `npm test -w @seo/web -- locations workspace` — FAIL.
- [ ] **Step 3: Implement** theo Interfaces. Với nhánh `inView` kiểm bằng `typeof view === 'object'` trước các nhánh có sẵn.
- [ ] **Step 4: Chạy lại** — PASS, và `npm run typecheck -w @seo/web` phải sạch lỗi. Mở rộng `View` không được làm vỡ code cũ; nếu `workspace.tsx` hoặc `run-view.tsx` vỡ kiểu thì chỉ sửa tối thiểu để biên dịch (phần giao diện mới làm ở Task 7).

---

### Task 7: Giao diện địa điểm

**Files:**
- Create: `apps/web/src/app/research/[id]/_components/location-gather.tsx`
- Modify: `apps/web/src/app/research/[id]/_components/workspace.tsx`, `keyword-panel.tsx`, `run-view.tsx`

**Interfaces:**
- Consumes: Task 5 (`POST research/runs/:id/locations` trả `RunStartedSchema`), Task 6 (`locationRows`, `View` mới, `viewToKey`, `keyToView`), `JobStatusSchema` và `useLoad(schema, path, poll, ms)` từ `@/lib/use-load`.
- Produces: `LocationGather({ runId, gathered, busy, onFinished }: { runId: number; gathered: boolean; busy: boolean; onFinished: () => void })`. Nút "Gom địa điểm" (đổi thành "Gom lại" khi `gathered`), `disabled` khi `busy` hoặc đang chạy; khi bấm: `callBe(RunStartedSchema, \`research/runs/${runId}/locations\`, jsonBody('POST', {}))`, sau đó hiện tiến độ bằng `useLoad(JobStatusSchema, \`jobs/${jobId}\`, active, 1500)` ở một thành phần con chỉ gắn khi có `jobId` (mẫu ở `competitor-dashboard.tsx` dòng ~70-100), gọi `onFinished()` khi `state` là `completed` hoặc `failed`; lỗi gọi API hiện `role="alert"` bằng `errorMessage`. Khi chưa `gathered` hiện một câu giải thích AI sẽ đọc từ khóa và gom địa điểm.
- `Workspace` nhận thêm prop `reload: () => void` (run-view truyền `() => setVersion((v) => v + 1)`).

Việc cần làm:
- `workspace.tsx`: trong thanh bên, sau danh sách cụm và trước "Ghi chú", thêm nhóm "Địa điểm" với các mục từ `locationRows`: mỗi địa điểm, "Không có địa điểm" (khi `none > 0`), "Chưa gom" (khi `pending > 0` và `gathered`; khi chưa `gathered` thì mục duy nhất là "Chưa gom địa điểm"). `NavItem` có `active` so sánh bằng `viewToKey`. `<select>` của màn nhỏ có thêm các lựa chọn tương ứng và dùng `keyToView` thay cho `Number(...) || ...`. Khi `shown` là view địa điểm, hiện `LocationGather` ngay trên bảng từ (`busy` lấy từ `BUSY.includes(detail.run.status)` trong `../../_components/labels`). View địa điểm có thể biến mất sau khi sửa (địa điểm không còn từ nào): rơi về `"all"` như cụm biến mất.
- `keyword-panel.tsx`: thêm `places: string[]` prop. Mục "Địa điểm": hiện `effective(location)` (rỗng thì "Không có địa điểm", `null` thì "Chưa gom"), lý do `location.aiReason`, ô nhập có `<datalist>` các nhãn hiện có, lưu khi `onBlur` nếu giá trị đổi (rỗng → `{ location: "" }`), nhãn "Đã sửa" khi `isEdited(k.location)`; điều kiện hiện nút "Quay về bản AI" thêm `isEdited(k.location)`.

- [ ] **Step 1: Viết** `LocationGather` và nối vào `workspace.tsx`, `keyword-panel.tsx`, `run-view.tsx`.
- [ ] **Step 2: Chạy** `npm run typecheck -w @seo/web`, `npm run lint -w @seo/web`, `npm test -w @seo/web` — 0 lỗi, mọi test PASS.
- [ ] **Step 3:** Kiểm tra bằng tay nằm ở Task 9 (worker không chạy app).
---

### Task 8: Nghiên cứu đối thủ từng từ

**Files:**
- Modify: `apps/web/src/lib/competitor-handoff.ts`
- Modify: `apps/web/src/app/research/[id]/_components/competitor-button.tsx`
- Modify: `apps/web/src/app/research/[id]/_components/workspace.tsx` (`ClusterHead`), `keyword-panel.tsx`
- Test: `apps/web/src/lib/competitor-handoff.test.ts` (mới)

**Interfaces:**
- Consumes: `CompetitorRunDto` (`researchMode`, `focusKeyword`, `id`) từ `@seo/shared`, `CreateCompetitorRun`/`CreateDirectCompetitorRun` path `competitors/runs/direct` (body `{ query, mode: "keyword" }`) và `competitors/runs/:id/serp`.
- Produces trong `competitor-handoff.ts`:
  - `startFromKeyword(text: string): Promise<{ runId: number; jobId: string }>`: `callBe(CompetitorRunSchema, "competitors/runs/direct", jsonBody("POST", { query: text, mode: "keyword" }))` rồi `callBe(CreateJobResponseSchema, \`competitors/runs/${run.id}/serp\`, jsonBody("POST", {}))`.
  - `keywordRunId(runs: { id: number; researchMode: string; focusKeyword: string }[], text: string): number | undefined`: trả id lượt đầu tiên có `researchMode === "keyword"` và `focusKeyword` bằng `text` sau khi bỏ dấu (gồm đ → d), hạ chữ thường, gộp khoảng trắng.
  - `CompetitorButton` đổi props thành `{ start: () => Promise<{ runId: number; jobId: string }>; existing?: number }`. `ClusterHead` truyền `start={() => startFromCluster(c.id)}`.

- [ ] **Step 1: Viết test lỗi.** `competitor-handoff.test.ts`: `keywordRunId` trả id khi `text` khác dấu hoặc hoa thường ("Thùng Carton" với lượt "thung carton"), trả `undefined` khi chỉ có lượt `cluster` hoặc `domain` cùng chữ (*Review Focus 5b*); `startFromKeyword` (mock `./be-client` và `./use-load` bằng `vi.mock`) gọi hai đường dẫn đúng thứ tự với body `{ query: "thùng carton", mode: "keyword" }` rồi `{}` và trả `{ runId, jobId }`.
- [ ] **Step 2: Chạy** `npm test -w @seo/web -- competitor-handoff` — FAIL.
- [ ] **Step 3: Implement** `startFromKeyword`, `keywordRunId`, và đổi `CompetitorButton` (nút đã có sẵn `disabled={state.busy}`, đó là chặn bấm hai lần). Trong `keyword-panel.tsx` thêm prop `competitors: { id: number; researchMode: string; focusKeyword: string }[]` (lấy từ `competitors.data?.items ?? []` trong `workspace.tsx`), hiển thị `<CompetitorButton start={() => startFromKeyword(k.text)} existing={keywordRunId(competitors, k.text)} />` chỉ khi `effective(k.status) !== "drop"`, kèm dòng nhắc "Từ chưa tra Google: có thể tốn điểm tra SERP." khi `k.serpState !== "done"`.
- [ ] **Step 4: Chạy lại** `npm test -w @seo/web`, `npm run typecheck -w @seo/web`, `npm run lint -w @seo/web` — PASS, 0 lỗi.
- [ ] **Step 5:** Kiểm tra bằng tay nằm ở Task 9 (worker không chạy app).
---

### Task 9: Kiểm tra toàn bộ

- [ ] **Step 1:** `npm run build:shared`, `npm test` (API + web + shared), `npm run lint` — mọi test PASS, 0 lỗi lint. Nếu thấy lỗi ngẫu nhiên `ECONNREFUSED` tới Mongo thì chạy lại API bằng `npx jest -i` trong `apps/api` (xem `docs/cap-nhat-cho-tuanbao205.md`).
- [ ] **Step 2:** `npm run build` — không lỗi.
- [ ] **Step 3: Kiểm tra bằng tay địa điểm** (cần backend, Redis, MongoDB đang chạy theo `docs/setup.md`; tốn vài lượt AI, báo người dùng trước khi chạy): mở một run đã xong; mục "Địa điểm" có "Chưa gom địa điểm"; bấm "Gom địa điểm"; thanh tiến độ chạy; xong thì thấy các địa điểm kèm số từ; bấm vào một địa điểm chỉ thấy từ đó; mở một từ và sửa địa điểm, thấy nhãn "Đã sửa" và nút quay về bản AI; trên màn hình hẹp (<1024px) `<select>` có cùng các lựa chọn.
- [ ] **Step 3b: Kiểm tra bằng tay nghiên cứu đối thủ** (có thể tốn điểm SERP nếu từ chưa có cache; báo người dùng trước): mở một từ trong panel, bấm "Nghiên cứu đối thủ" — chuyển sang `/competitors?run=...&job=...` và lượt có từ đó là từ khóa chính; quay lại, mở lại từ đó: nút đổi thành "Mở nghiên cứu đối thủ" và dẫn tới cùng lượt; nút của cụm vẫn chạy như cũ.
- [ ] **Step 3c:** Báo cáo kết quả thật, kể cả phần nào chưa chạy được.
- [ ] **Step 4:** Cập nhật `docs/superpowers/specs/2026-12-07-keyword-location-tab-design.md` nếu có chỗ code khác thiết kế. Không commit; để người dùng quyết.

## Parallel run

| Wave | Task | Model (exact `provider/model#variant`) | Fallback chain | Files it owns | Verify command |
|---|---|---|---|---|---|
| 0 | 1 schema dùng chung (light) | opencode-go/deepseek-v4.1-flash | glm-5.3-flash > hy4 > mimo-v2.6-pro > claude-haiku-5-5 > minimax-m3.1-flash | `packages/shared/src/keyword.schema.ts`, `keyword.schema.test.ts`, `apps/web/src/app/research/[id]/_utils/{workspace,clusters,export-csv}.test.ts` | `npm run build:shared && npm test -w @seo/shared && npm run typecheck -w @seo/web` |
| 0 | 3 rule gom địa điểm | opencode-go/deepseek-v4.1-flash | glm-5.3-flash > glm-5.3 > hy4 > minimax-m4 > qwen4-max | `apps/api/src/modules/keyword-research/rules/location.rules.ts`, `location.rules.spec.ts` | `npm run build:shared && npm test -w @seo/api -- location.rules && npm run typecheck -w @seo/api` |
| 0 | 8 nghiên cứu đối thủ từng từ | opencode-go/deepseek-v4.1-flash | glm-5.3-flash > glm-5.3 > hy4 > minimax-m4 > qwen4-max | `apps/web/src/lib/competitor-handoff.ts`, `competitor-handoff.test.ts`, `.../research/[id]/_components/{competitor-button,workspace,keyword-panel}.tsx` | `npm run build:shared && npm test -w @seo/web -- competitor-handoff && npm run typecheck -w @seo/web && npm run lint -w @seo/web` |
| 1 | 2 lưu, đọc, sửa địa điểm ở backend | opencode-go/deepseek-v4.1-flash | glm-5.3-flash > glm-5.3 > hy4 > minimax-m4 > qwen4-max | `.../keyword-research/db/collections.ts`, `research.repo.ts`, `research.service.ts`, `research.service.spec.ts` | `npm run build:shared && npm test -w @seo/api -- research.service && npm run typecheck -w @seo/api` |
| 1 | 6 dữ liệu và View theo địa điểm ở web | opencode-go/deepseek-v4.1-flash | glm-5.3-flash > glm-5.3 > hy4 > minimax-m4 > qwen4-max | `.../research/[id]/_utils/locations.ts`, `locations.test.ts`, `workspace.ts`, `workspace.test.ts` (và `_components/workspace.tsx`, `run-view.tsx` chỉ khi cần để biên dịch) | `npm run build:shared && npm test -w @seo/web -- locations workspace && npm run typecheck -w @seo/web` |
| 2 | 4 dịch vụ gom địa điểm và prompt (hard) | opencode-go/glm-5.3-flash | glm-5.3 > minimax-m4 > qwen4-max > hy4 | `.../keyword-research/location.service.ts`, `location.service.spec.ts`, `apps/api/prompts/keyword-research/kw-location.md` | `npm run build:shared && npm test -w @seo/api -- location.service && npm run typecheck -w @seo/api` |
| 2 | 7 giao diện địa điểm | opencode-go/deepseek-v4.1-flash | glm-5.3-flash > glm-5.3 > hy4 > minimax-m4 > qwen4-max | `.../research/[id]/_components/{location-gather,workspace,keyword-panel,run-view}.tsx` | `npm run build:shared && npm test -w @seo/web && npm run typecheck -w @seo/web && npm run lint -w @seo/web` |
| 3 | 5 endpoint, job, đăng ký module (hard) | opencode-go/glm-5.3-flash | glm-5.3 > minimax-m4 > qwen4-max > hy4 | `.../keyword-research/{research.controller,research.processor,research.module,research.service}.ts`, `research.service.spec.ts`, `research.processor.spec.ts` | `npm run build:shared && npm test -w @seo/api -- research && npm run typecheck -w @seo/api && npm run lint -w @seo/api` |

Task 9 (kiểm tra toàn bộ và thử tay) do conductor làm, không giao cho worker.

Concurrency cap: 3
Integration check after each wave: `npm run build:shared && npm test && npm run typecheck && npm run lint`

Quyết định chia lại:
- Task 3 và Task 4 cùng ghi `location.spec.ts`: tách thành `location.rules.spec.ts` (Task 3) và `location.service.spec.ts` (Task 4) để Task 3 chạy được ở wave 0.
- Task 3 không phụ thuộc task nào (chỉ dùng `normKey` và `reasonProblem` có sẵn), nên vào wave 0 cùng Task 1.
- Task 8 chỉ dùng API đối thủ có sẵn và không cần Task 1 đến 7, nên vào wave 0. Nó chung `workspace.tsx` và `keyword-panel.tsx` với Task 7, nên Task 7 đứng sau (wave 2).
- Task 7 chỉ cần hợp đồng API của Task 5 (đường dẫn và kiểu trả về), không cần code, nên chạy ở wave 2 song song với Task 4 chứ không đợi Task 5.
- Task 2 và Task 5 cùng sửa `research.service.ts` và `research.service.spec.ts`: Task 5 phải đứng sau Task 2 (đã đúng theo phụ thuộc qua Task 4).
- Task 6 có thể phải sửa tối thiểu `workspace.tsx` để biên dịch sau khi mở rộng `View`; nó ở wave 1, sau Task 8 (wave 0) và trước Task 7 (wave 2), nên không trùng file cùng wave.
- Các bước thử tay của Task 7 và Task 8 chuyển sang Task 9: worker không chạy app và các bước đó tốn tiền AI hoặc điểm SERP.
- Task 1 sửa cả ba fixture web (`workspace.test.ts`, `clusters.test.ts`, `export-csv.test.ts`) vì cả ba dựng `KeywordDto`; Task 6 sửa `workspace.test.ts` sau Task 1 (wave 1 sau wave 0).
- Không có task `critical`: không có migration dữ liệu, bảo mật hay lõi đồng thời. Task 4 và Task 5 là `hard` (logic AI nhiều lô, hành vi processor), bắt đầu bằng GLM-5.3 Flash.
