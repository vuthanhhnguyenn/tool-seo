# Luna Writer · Chứng cứ, dàn ý và biên tập — Kế hoạch triển khai

> **Dành cho agent triển khai:** Bắt buộc dùng `superpowers:subagent-driven-development` hoặc `superpowers:executing-plans`, làm từng task. Theo dõi bằng checkbox.

**Mục tiêu:** Hoàn tất phase 4–6: lưu chứng cứ có phiên bản, phân bổ chứng cứ vào dàn ý và chỉ giữ kết quả refine an toàn sau khi chấm lại.

**Kiến trúc:** Dùng một schema chứng cứ chung giữa Zod và Pydantic; chụp bản chứng cứ cùng phiên bản dàn ý. Outline nhận insight đối thủ qua handoff đã có, còn refine giữ nguyên bản AI gốc và đối chiếu báo cáo trước khi lưu phiên bản sửa.

**Stack:** TypeScript/Zod (`@seo/shared`), Python 3.13/Pydantic/FastAPI (`apps/writer`), Nest rule endpoint hiện có, Next.js.

**Spec:** `docs/superpowers/specs/2026-12-12-writing-research-master-design.md` — phase 4–6 và các yêu cầu §7–§8.

## Ràng buộc chung

- Phạm vi chỉ gồm phase 4 (chứng cứ), phase 5 (dàn ý), phase 6 (refine); handoff insight đối thủ là đầu vào của outline, không mở rộng dịch vụ nghiên cứu đối thủ.
- Không thêm provider, lượt AI mặc định, dependency, URL chứng cứ nhập tay, hoặc ghi WordPress; chứng cứ không tự xuất vào HTML.
- Giá, giao hàng, bảo hành và thông tin riêng Hupuna chỉ dựa vào dữ liệu doanh nghiệp được phép; thiếu thì giữ `[CẦN BỔ SUNG: …]`. Không tự chọn giữa thông số mâu thuẫn.
- Dữ liệu cũ không có chứng cứ vẫn đọc và lưu được (`evidence=[]`, `sourceIds=[]`); mỗi phiên bản mới giữ snapshot và lịch sử cũ.
- Technical fact chưa xác minh tiếp tục là cảnh báo W/tô vàng; refine không được đổi số, đơn vị, phủ định, cam kết hoặc dấu thiếu dữ liệu.
- Không commit trừ khi người dùng yêu cầu.

## Trọng tâm rà soát

- Fact trỏ tới URL không có trong nguồn đã đọc hoặc thiếu đoạn trích: không được gắn làm chứng cứ; kiểm trong Task 1.
- Hai nguồn có số/đơn vị mâu thuẫn: giữ trạng thái cần người kiểm tra, không chọn một giá trị; kiểm trong Task 1.
- Dàn ý phiên bản cũ không có evidence/sourceIds: vẫn đọc, sửa, lưu và viết được; kiểm trong Task 2.
- Handoff đối thủ rỗng, lỗi hoặc bị xóa: outline vẫn chạy, không biến URL insight thành chứng cứ không có snapshot; kiểm trong Task 2.
- Refine đổi số/đơn vị, phủ định, cam kết, placeholder hoặc làm phát sinh lỗi dữ kiện: bỏ sửa đó, giữ bản gốc và các liên kết chứng cứ; kiểm trong Task 3.

---

### Task 1: Schema chứng cứ và snapshot nguồn

**Files:**
- Modify: `packages/shared/src/writing.schema.ts`, `packages/shared/src/writing.schema.test.ts`
- Modify: `apps/writer/writer/models.py`, `apps/writer/writer/research_service.py`, `apps/writer/prompts/task-research.md`
- Create: `apps/writer/tests/test_research.py`

**Interfaces:**
- Tạo `EvidenceRecord` giống nhau ở Zod/Pydantic với JSON fields: `id: string`, `kind: "web" | "catalog" | "company" | "rewrite" | "competitor"`, `title: string`, `url: string | null`, `excerpt: string`, `capturedAt: string`, `sourceVersion: string`.
- `sourceVersion` là SHA-256 của `kind + normalized URL (nếu có) + excerpt`; `id` là `ev_` và 16 ký tự đầu của hash. Không dùng URL hoặc excerpt do model tự dựng làm chứng cứ nếu nguồn không có trong danh sách đã đọc.
- `ResearchFact` giữ `text` và `sourceUrl`, thêm `evidenceId`; `ResearchResult` giữ các trường cũ và thêm `evidence: EvidenceRecord[]` mặc định rỗng. Trường mới optional khi đọc dữ liệu cũ.
- Nguồn fact trong nghiên cứu phải trả `excerpt`; code chỉ tạo EvidenceRecord khi URL khớp chính xác một source đã trả về và excerpt không rỗng. Nếu không, giữ fact ở trạng thái cần kiểm tra, không gán `evidenceId`.

- [ ] **Bước 1: Viết test lỗi** trong `apps/writer/tests/test_research.py` và `packages/shared/src/writing.schema.test.ts`:
  - `test_research_fact_gets_evidence_only_for_a_returned_source`: source URL khớp + excerpt tạo ID ổn định; URL ngoài danh sách hoặc excerpt rỗng không có evidence ID.
  - `test_evidence_version_changes_when_excerpt_changes`: cùng URL nhưng excerpt khác tạo `sourceVersion` khác.
  - Schema từ chối URL sai và chấp nhận research record cũ thiếu `evidence`.
- [ ] **Bước 2: Chạy test mục tiêu**, mong đợi FAIL:

  ```powershell
  uv run --directory apps/writer pytest tests/test_research.py -q
  npm run test -w @seo/shared -- src/writing.schema.test.ts
  ```
- [ ] **Bước 3: Cài đặt** schema song song và cập nhật prompt research để trả excerpt nguyên văn gắn với URL nguồn; không đổi giới hạn nguồn hoặc gọi thêm lượt.
- [ ] **Bước 4: Chạy lại hai lệnh trên**, mong đợi PASS; hash lặp lại ổn định và record cũ parse được.

### Task 2: Dàn ý gắn chứng cứ và nhận competitor insights

**Files:**
- Modify: `packages/shared/src/writing.schema.ts`, `packages/shared/src/writing.schema.test.ts`
- Modify: `apps/writer/writer/models.py`, `apps/writer/writer/brief.py`, `apps/writer/writer/outline_service.py`
- Modify: `apps/writer/prompts/task-outline.md`, `apps/writer/prompts/task-outline-fix.md`
- Modify: `apps/web/src/app/writing/[id]/_components/outline-editor.tsx`, `outline-section.tsx`, `apps/web/src/app/writing/[id]/_utils/outline-ops.ts`
- Create: `apps/web/src/app/writing/[id]/_components/section-evidence.tsx`
- Test: `apps/writer/tests/test_outline.py`, `apps/web/src/app/writing/[id]/_utils/outline-ops.test.ts`

**Interfaces:**
- `OutlineDoc.evidence: EvidenceRecord[]` mặc định `[]`; mỗi `OutlineSection.sourceIds: string[]` mặc định `[]` và được giữ khi serialize. ID gán cho mục phải tồn tại trong snapshot `OutlineDoc.evidence`.
- Mirror `CompetitorOutlineHandoffSchema` trong Python thành `CompetitorOutlineHandoff`: `clusterId`, `clusterName`, `intent`, `focusKeyword`, `secondaryKeywords`, `mandatoryTopics`, `missingTopics`, `opportunities`, `suggestedH2H3`, `evidenceUrls`, `priorities[{topic, priority, reason, evidenceUrls}]`, `sources[{url, title}]`.
- Chốt hàm: `build_brief(...) -> tuple[dict, list[dict], str, CompetitorOutlineHandoff | None]`; `OutlineService._question(article: dict, brief: dict, competitor_insights: CompetitorOutlineHandoff | None) -> str`. Handoff chính là kết quả `BeClient.competitor_handoff`; không gọi lại service.
- Prompt nhận insight trong khối riêng như gợi ý độ phủ, không coi insight/URL là sự thật đã kiểm chứng. Chỉ `EvidenceRecord` trong snapshot mới được gán vào `sourceIds`.
- `SectionEvidence` nhận `evidence`, `selectedIds`, `onChange(ids)`; chỉ cho xem, chọn, bỏ gán và gán lại record có sẵn. Không cho nhập URL mới.

- [ ] **Bước 1: Viết test lỗi**:
  - `test_outline_assigns_only_ids_from_its_evidence_snapshot`: evidence IDs hợp lệ được giữ; ID lạ bị loại trước khi lưu và bị từ chối nếu do người dùng gửi.
  - `test_outline_accepts_missing_competitor_handoff`: handoff `None` vẫn dựng được outline; topic/opportunity và evidence IDs không bị bịa.
  - `test_legacy_outline_defaults_evidence_and_source_ids`: đọc rồi serialize outline cũ cho `[]`, không làm mất heading hoặc keyword.
  - Test `outline-ops`: chọn/bỏ một ID chỉ đổi `sourceIds` của đúng mục.
- [ ] **Bước 2: Chạy test mục tiêu**, mong đợi FAIL:

  ```powershell
  uv run --directory apps/writer pytest tests/test_outline.py -q
  npm run test -w @seo/web -- 'src/app/writing/[id]/_utils/outline-ops.test.ts'
  ```
- [ ] **Bước 3: Cài đặt** schema, handoff, prompt và picker theo Interfaces; mọi lần generate/fix/save/AI edit giữ snapshot, còn competitor handoff lỗi vẫn cho tạo outline theo hành vi fallback hiện tại.
- [ ] **Bước 4: Chạy lại hai lệnh trên**, mong đợi PASS; kiểm tra URL competitor không được serialize thành EvidenceRecord nếu không có excerpt/snapshot.

### Task 3: Refine an toàn và đối chiếu sau sửa

**Files:**
- Modify: `apps/writer/writer/refine.py`, `apps/writer/writer/draft_service.py`, `apps/writer/prompts/task-refine.md`
- Test: `apps/writer/tests/test_refine.py`, `apps/writer/tests/test_draft.py`

**Interfaces:**
- `apply_edits(parts, edits, keep=(), protected_by_section: dict[int, list[str]] | None = None) -> tuple[list[Part], list[ReviewEdit]]`; chỉ nhận sửa có quote khớp nguyên văn, giữ nguyên token số/đơn vị, phủ định, cam kết, `[CẦN BỔ SUNG]`, từ khóa được giữ và bằng chứng đã gán cho mục.
- `DraftService._refine(article, doc, parts, cached)` tiếp tục trả `(parts, applied)`; prompt nhận EvidenceRecord được gán cho từng mục để đối chiếu, không được tạo claim hoặc nguồn mới.
- Trước khi lưu phiên bản refine, gọi rule check trên bản sau sửa và so với report của bản gốc. Nếu sửa tạo lỗi dữ kiện/chặn mới thì bỏ toàn bộ kết quả refine, giữ report và version gốc; nếu đạt thì lưu thành version riêng, sau đó phát report của version cuối.

- [ ] **Bước 1: Viết test lỗi**:
  - `test_refine_rejects_changed_measurement_negation_and_commitment`: thay `20 micron` thành `25 micron`, bỏ “không”, hoặc thêm “cam kết” đều bị bỏ.
  - `test_refine_keeps_placeholders_and_section_evidence`: dấu thiếu và sourceIds còn nguyên sau sửa hợp lệ.
  - `test_refine_rolls_back_when_recheck_adds_a_blocking_fact_finding`: không lưu version refine khi check phát hiện lỗi mới; version AI gốc còn là draft hiện hành.
  - `test_refine_saves_a_new_version_when_recheck_is_clean`: lưu version mới, report mới và giữ version trước.
- [ ] **Bước 2: Chạy test mục tiêu**, mong đợi FAIL:

  ```powershell
  uv run --directory apps/writer pytest tests/test_refine.py tests/test_draft.py -q
  ```
- [ ] **Bước 3: Cài đặt** kiểm tra token an toàn trong `refine.py`; trong `DraftService.generate`, chỉ persist kết quả sau lần check/so sánh report, giữ nguyên bản gốc đã lưu trước refine.
- [ ] **Bước 4: Chạy lại lệnh trên**, mong đợi PASS; kiểm tra SSE `refined`, `report`, `done` chỉ phản ánh version đang được giữ.

## Tự rà trước khi triển khai

- Phủ spec: phase 4 → Task 1; phase 5 và handoff competitor → Task 2; phase 6, version gốc và kiểm tra sau refine → Task 3.
- Tính nhất quán: EvidenceRecord fields dùng cùng camelCase trong JSON; `sourceIds` chỉ trỏ đến `OutlineDoc.evidence`; `competitor_insights` là optional và dùng handoff hiện có.
- Rà lỗi: năm nhóm ở “Trọng tâm rà soát” đều có test trong task sở hữu; dữ liệu cũ và handoff rỗng có mặc định rõ.
- Giới hạn: không làm phase 7–10, không xây nguồn crawl mới, không phát hành hoặc kết luận chất lượng từ dữ liệu giả lập.
