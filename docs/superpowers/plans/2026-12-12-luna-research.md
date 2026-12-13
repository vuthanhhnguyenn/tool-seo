# Nghiên cứu từ khóa và đối thủ (Phase 7–8) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hoàn thiện riêng nghiên cứu từ khóa và đối thủ ở phase 7–8, rồi chuyển từ khóa đã duyệt cùng dữ liệu tham khảo hiện có sang Writer.

**Architecture:** Giữ Keyword Research và Competitor Research độc lập; chỉ trao đổi qua các schema/handoff hiện có. Writer nhận `competitorRunId`, dựng brief từ handoff và reference outline đang có; không thêm collection hay luồng dữ liệu song song.

**Tech Stack:** NestJS, TypeScript, Zod, MongoDB, BullMQ, Next.js, FastAPI, Pydantic, Vitest, Jest, pytest.

**Spec:** `docs/superpowers/specs/2026-12-12-writing-research-master-design.md` — phase 7–8, mục “Prompt và pipeline”, “Kiểm chứng và thời gian”.

## Global Constraints

- Chỉ làm phase 7 (mở rộng, lọc, phân cụm, keyword map) và phase 8 (nối insight đối thủ vào dàn ý).
- Giữ NestJS, FastAPI, MongoDB và các module hiện có; không thêm provider, thư viện, database hoặc collection.
- Không gọi SERP để gom cụm. Không bịa volume, giá, khu vực giao hàng, số liệu SEO hoặc dữ kiện Hupuna.
- Nest gọi AI qua `AiCallService` và `runWithFixes`; output JSON phải được kiểm tra bằng schema; prompt nằm trong `apps/api/prompts/`.
- Giữ bản AI và bản sửa tay (`Editable<T>`); chạy lại phải giữ sửa tay hoặc yêu cầu xác nhận trước khi ghi đè.
- Hai module nghiên cứu chỉ trao đổi qua `ClusterHandoffSchema`; Writer nhận dữ liệu đối thủ qua `competitorRunId` và `CompetitorOutlineHandoffSchema` hiện có.
- Chỉ chuyển từ khóa đã duyệt và reference outline người dùng chọn; WordPress chỉ đọc, không đăng hoặc ghi bài.

## Review Focus

- 0 hoặc quá 25 biến thể: danh sách rỗng hợp lệ, biến thể vượt trần bị loại; test tại Task 1.
- Sửa chính tả làm đổi số, đơn vị hoặc vật liệu: giữ nguyên dữ kiện đầu vào; test tại Task 1.
- Cụm nhập intent khác nhau hoặc từ đơn lẻ: không gộp sai nhu cầu; thiếu volume thì không giả số; test tại Task 2.
- Keyword map thiếu quyết định, URL ngoài ứng viên hoặc ghi đè chỉnh sửa tay: từ chối/giữ bản sửa theo quy tắc; test tại Task 2.
- Dưới 3 trang đối thủ đọc được hoặc thiếu căn cứ: giảm độ tin cậy và không kết luận lỗi/đặc tính thiếu chứng cứ; test tại Task 3 và Task 4.

---

### Task 1: Giới hạn mở rộng và bảo toàn dữ kiện khi lọc

**Files:**
- Modify: `apps/api/src/modules/keyword-research/rules/expand.rules.ts`
- Modify: `apps/api/src/modules/keyword-research/rules/filter.rules.ts` (chỉ nếu cần chặn thay đổi dữ kiện được bảo vệ)
- Modify: `apps/api/prompts/keyword-research/kw-expand.md`
- Modify: `apps/api/prompts/keyword-research/kw-filter.md`
- Test: `apps/api/src/modules/keyword-research/collect.spec.ts`
- Test: `apps/api/src/modules/keyword-research/filter.spec.ts`

**Interfaces:**
- Consumes: `ExpandInput`, `FilterInput`, `expandRules`, `filterRules` hiện có.
- Produces: giữ nguyên kiểu đầu ra; giới hạn `MAX_VARIANTS = 25`, chấp nhận `variants: []`.

- [ ] **Step 1: Viết test thất bại** cho danh sách rỗng, 26 biến thể, và từ được sửa chính tả có số/đơn vị/vật liệu. Assertion tối thiểu:

```ts
expect(findingsFor(input([]))).toEqual([]);
expect(findingsFor(input(many(26)))).toContainEqual(expect.objectContaining({ ruleId: 'KW-03' }));
expect(effectiveSpelling('màng PE 3 lớp 5 mm')).toContain('3 lớp 5 mm');
```

- [ ] **Step 2: Chạy test mục tiêu**

Run: `npm test -w @seo/api -- --runInBand src/modules/keyword-research/collect.spec.ts src/modules/keyword-research/filter.spec.ts`
Expected: test mới FAIL vì giới hạn hiện là 30 hoặc dữ kiện chưa được bảo vệ.

- [ ] **Step 3: Sửa rule và prompt** — đặt trần 25; yêu cầu AI có thể trả rỗng, không tạo volume/giá/địa danh và không đổi số, đơn vị, vật liệu khi sửa từ. Không thêm xử lý lọc theo volume thấp.

- [ ] **Step 4: Chạy lại test mục tiêu**

Run: `npm test -w @seo/api -- --runInBand src/modules/keyword-research/collect.spec.ts src/modules/keyword-research/filter.spec.ts`
Expected: PASS; biến thể vượt 25 bị đánh dấu, danh sách rỗng qua rule, dữ kiện bảo vệ không bị đổi.

### Task 2: Phân cụm theo nhu cầu và keyword map có thể tin cậy

**Files:**
- Modify: `apps/api/prompts/keyword-research/cl-group.md`
- Modify: `apps/api/prompts/keyword-research/cl-refine.md`
- Modify: `apps/api/prompts/keyword-research/cl-assign.md`
- Modify: `apps/api/prompts/keyword-research/km-map.md`
- Modify: `apps/api/src/modules/keyword-research/group.service.ts` và `map.service.ts` nếu test chỉ ra sai lệch
- Test: `apps/api/src/modules/keyword-research/group.spec.ts`
- Test: `apps/api/src/modules/keyword-research/map.service.spec.ts`

**Interfaces:**
- Consumes: `GroupService.group/assign`, `MapService.run(runId, overwriteEdited): Promise<MapResult>`.
- Produces: giữ `ClusterTarget`, `MapResult`, `Editable<T>` và `ClusterHandoffSchema` hiện có; mỗi quyết định AI có lý do cụ thể.

- [ ] **Step 1: Viết regression tests** cho “cách đo hộp carton” và “mua hộp carton” phải tách; từ đơn lẻ không bị ép vào cụm sai; head chọn volume thật lớn nhất, hoặc giữ lựa chọn AI khi tất cả volume thiếu; map chỉ chọn URL ứng viên và giữ target người dùng đã sửa khi `overwriteEdited=false`.

```ts
expect(intentOf('cách đo hộp carton')).not.toBe(intentOf('mua hộp carton'));
expect(await editedTargetAfterMap(false)).toEqual(userTarget);
expect(mappedUrls.every((url) => candidates.includes(url))).toBe(true);
```

- [ ] **Step 2: Chạy test mục tiêu**

Run: `npm test -w @seo/api -- --runInBand src/modules/keyword-research/group.spec.ts src/modules/keyword-research/map.service.spec.ts`
Expected: test mới FAIL nếu prompt/rule hiện tại cho phép gộp hoặc ghi đè sai.

- [ ] **Step 3: Cập nhật prompt/rule tối thiểu** — yêu cầu một bài phải trả lời trọn nhu cầu chung; giữ riêng intent informational với mua hàng và loại sản phẩm khác nhau; không ép gộp cụm đơn; head dựa volume có thật; mỗi cụm có lý do. Map phải ra đúng một quyết định/cụm, chỉ dùng URL ứng viên, giữ chỉnh sửa tay.

- [ ] **Step 4: Chạy lại test mục tiêu**

Run: `npm test -w @seo/api -- --runInBand src/modules/keyword-research/group.spec.ts src/modules/keyword-research/map.service.spec.ts`
Expected: PASS; dữ liệu người dùng đã sửa còn nguyên khi chạy map mặc định.

### Task 3: Insight đối thủ gắn bằng chứng và mức tin cậy

**Files:**
- Modify: `apps/api/prompts/competitor-research/insights.md`
- Modify: `apps/api/src/modules/competitor-research/insight.service.ts`
- Modify: `apps/api/src/modules/competitor-research/competitor.service.ts`
- Test: `apps/api/src/modules/competitor-research/insight.service.spec.ts`
- Test: `apps/api/src/modules/competitor-research/competitor.service.spec.ts`

**Interfaces:**
- Consumes: `CompetitorInsightSchema`, comparison và các trang đã crawl.
- Produces: giữ `CompetitorOutlineHandoffSchema` hiện có; `sources` chỉ gồm trang đã đọc được, URL bằng chứng phải thuộc nguồn của lượt nghiên cứu.

- [ ] **Step 1: Viết test thất bại** cho insight chỉ tham chiếu URL hợp lệ, tách ý phổ biến khỏi cơ hội có ích cho người mua, và handoff loại trang crawl lỗi/chưa đọc. Kiểm ca có 0, 2 và 3 trang đọc được.

```ts
expect(out.evidenceUrls.every((url) => allowedUrls.has(url))).toBe(true);
expect(handoff.sources).toEqual(readablePagesOnly);
expect(confidenceFor(2)).toBe('low');
```

- [ ] **Step 2: Chạy test mục tiêu**

Run: `npm test -w @seo/api -- --runInBand src/modules/competitor-research/insight.service.spec.ts src/modules/competitor-research/competitor.service.spec.ts`
Expected: test mới FAIL tại ca nguồn không đọc được hoặc thiếu mức tin cậy.

- [ ] **Step 3: Sửa prompt và handoff hiện có** — yêu cầu ghi URL/lý do cho ý, không suy đoán đối thủ sai hoặc thông số; dưới 3 trang đọc được phải hạ độ tin cậy. Dùng `sources` hiện có để đếm trang đọc được; không tạo collection hay API handoff mới.

- [ ] **Step 4: Chạy lại test mục tiêu**

Run: `npm test -w @seo/api -- --runInBand src/modules/competitor-research/insight.service.spec.ts src/modules/competitor-research/competitor.service.spec.ts`
Expected: PASS; không có URL ngoài nguồn hoặc khẳng định thiếu bằng chứng.

### Task 4: Chuyển dữ liệu đã duyệt sang Writer qua hợp đồng hiện tại

**Files:**
- Modify: `apps/web/src/app/competitors/_components/send-to-writing-modal.tsx`
- Test: `apps/web/src/app/competitors/_components/send-to-writing-modal.test.ts`
- Modify: `apps/writer/writer/brief.py`
- Modify: `apps/writer/writer/outline_service.py`
- Test: `apps/writer/tests/test_brief.py`
- Test: `apps/writer/tests/test_outline.py`

**Interfaces:**
- Consumes: `approvedKeywords`, `activeOption`, `competitorRunId`; `ArticleCreate.competitorRunId`; `BeClient.competitor_handoff(run_id)`.
- Produces: `buildWriterHandoff(input): Pick<ArticleCreate, 'focusKeyword' | 'secondaryKeywords' | 'questions' | 'notes' | 'competitorRunId'>`; Writer ánh xạ `mandatoryTopics` thành `Y*`, `opportunities` thành `O*` trong `OutlineBrief.requiredIdeas`.
- Quyết định contract: giữ nguyên `ArticleCreate`, `CompetitorOutlineHandoffSchema`, `OutlineBrief`; không tạo endpoint, schema hoặc bảng tham chiếu mới. URL chứng cứ ở handoff nội bộ, không tự chèn vào HTML.

- [ ] **Step 1: Viết test thất bại** cho mapper chỉ lấy từ khóa đã duyệt, gắn đúng `competitorRunId`, gửi reference outline đang chọn; Writer nhận Y/O từ handoff và thêm nhắc độ tin cậy thấp khi handoff có dưới 3 `sources`.

```ts
expect(payload.secondaryKeywords).toEqual(approvedOnly);
expect(payload.competitorRunId).toBe(runId);
```

```py
assert brief['requiredIdeas'] == [{'id': 'Y1', 'text': 'ý bắt buộc'}, {'id': 'O1', 'text': 'cơ hội'}]
assert 'độ tin cậy thấp' in outline_question if len(sources) < 3 else True
```

- [ ] **Step 2: Chạy test mục tiêu**

Run: `npm test -w @seo/web -- send-to-writing-modal.test.ts`
Run: `uv run --directory apps/writer pytest apps/writer/tests/test_brief.py apps/writer/tests/test_outline.py`
Expected: test mới FAIL nếu từ chưa duyệt hoặc nguồn ít vẫn đi vào brief như dữ kiện chắc chắn.

- [ ] **Step 3: Nối handoff hiện có** — tạo `buildWriterHandoff` từ dữ liệu đã duyệt và option được chọn; giữ `competitorRunId` để Writer đọc `GET /competitors/runs/:id/handoff`; đưa giới hạn nguồn vào ngữ cảnh lập dàn ý mà không đổi `OutlineBrief` đã lưu.

- [ ] **Step 4: Chạy lại test mục tiêu**

Run: `npm test -w @seo/web -- send-to-writing-modal.test.ts`
Run: `uv run --directory apps/writer pytest apps/writer/tests/test_brief.py apps/writer/tests/test_outline.py`
Expected: PASS; từ chờ duyệt không được gửi, ý và reference outline đã chọn tới đúng brief, thiếu nguồn được báo là độ tin cậy thấp.
