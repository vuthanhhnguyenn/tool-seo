# Viết theo cụm và biên tập cả bài: kế hoạch triển khai

> **Cho worker:** làm theo từng task, mỗi task một commit riêng. Chỉ sửa file thuộc task của mình.

**Mục tiêu:** bài viết hết lan man và lặp ý bằng hai thay đổi ở bước 11: (1) viết theo cụm, cụm sau đọc chữ thật của các mục trước; (2) một lượt biên tập cả bài sửa thẳng, lưu thành phiên bản riêng để quay về.

**Kiến trúc:** `DraftService.generate` đổi từ "viết mọi phần cùng lúc" sang các làn sóng: các mục chia cụm `writer_cluster` (mặc định 2), mỗi cụm chạy song song, cụm sau nhận nguyên văn các mục đã xong; mở bài và FAQ viết cuối cùng khi đã có cả thân bài. Sau khi lưu bản AI gốc, một lượt `refine` (Haiku 5.5 mặc định) trả danh sách sửa; code lọc sửa không an toàn rồi áp, lưu bản "AI biên tập", chấm lại bằng rule. Sự kiện SSE mới `refined`.

**Stack:** Python FastAPI (`apps/writer`), Next.js (`apps/web`), pytest, vitest.

**Spec:** `docs/superpowers/specs/2026-12-10-writing-pipeline-b-and-ui-design.md` (mục "Đợt 2").

## Ràng buộc chung

- Chạy kiểm writer từ worktree: `cd apps/writer && PYTHONUTF8=1 PYTHONPATH=. E:/tool/apps/writer/.venv/Scripts/python.exe -m pytest -q` (không có `.venv` trong worktree; `PYTHONPATH=.` bắt buộc để import `writer` của worktree, không phải của cây chính).
- Prompt nằm trong `apps/writer/prompts/`, đã có sẵn `task-refine.md` và các dặn "Các mục đã viết" (không sửa).
- Không chạy `eslint --fix` ngoài các file của task; không chạm file của task khác.
- Commit không gắn tag Claude, chỉ tên người dùng (`git config user.name`).
- Model dàn ý và biên tập mặc định `claude-haiku-5-5` (rẻ hơn Qwen3.8-max khoảng 24 lần mỗi lượt; đổi bằng env nếu muốn), viết `gpt-6-luna` (đã có). Nội dung tiếng Việt có dấu.
- Hợp đồng sự kiện: `event("refined", {"applied": int, "edits": [{"sectionIndex": int, "kind": str, "reason": str}]})`, chỉ phát khi `applied > 0`.

## Review Focus

- Một mục viết lỗi (không có chữ) không được chặn cụm sau; cụm sau vẫn chạy với các mục còn lại.
- Lượt biên tập lỗi mạng hoặc trả JSON hỏng: bài vẫn lưu bản AI gốc, không mất chữ, `done` vẫn phát.
- Sửa chèn số mới, thêm "cam kết/bảo hành/miễn phí", hoặc xóa `[CẦN BỔ SUNG` bị bỏ (không áp).
- `quote` không có trong mục (sai chữ) bị bỏ, không làm hỏng mục khác.
- `writer_cluster = 1` chạy tuần tự từng mục; `writer_refine = false` bỏ qua biên tập; bài chỉ 1 mục vẫn chạy.
- Viết lại một mục (`regenerate`) cũng nhận chữ của các mục còn lại.

---

### Task 1: Cấu hình model biên tập và cụm

**Files:**
- Modify: `apps/writer/writer/config.py`, `apps/writer/writer/llm.py`, `apps/writer/.env.example`
- Test: `apps/writer/tests/test_llm.py`

**Interfaces:**
- Produces: `Settings.model_planning` mặc định `"claude-haiku-5-5"`; `Settings.model_editing: str = "claude-haiku-5-5"`; `Settings.writer_cluster: int = 2`; `Settings.writer_refine: bool = True`. `TASK_KIND["refine"] = "editing"`. `Llm.model_for(task)` trả `models.get(kind)`, rơi về `models["polish"]` khi thiếu khóa. Hàm tạo `Llm` trong `llm.py` truyền `"editing": settings.model_editing`.

- [ ] **Step 1: Viết test lỗi** trong `tests/test_llm.py`:
  - `test_refine_uses_the_editing_model`: `Llm(None, None, {"planning":"p","writing":"w","polish":"pol","light":"l","editing":"e"}).model_for("refine") == "e"`.
  - `test_refine_falls_back_to_polish_without_an_editing_model`: cùng dict nhưng không có `"editing"` thì `model_for("refine") == "pol"`.
  - `test_defaults_use_haiku_for_planning_and_editing`: `Settings()` có `model_planning == model_editing == "claude-haiku-5-5"`, `writer_cluster == 2`, `writer_refine is True`.
- [ ] **Step 2: Chạy** `pytest tests/test_llm.py -q`, mong đợi FAIL.
- [ ] **Step 3: Cài đặt** như mục Interfaces; thêm `MODEL_EDITING`, `WRITER_CLUSTER`, `WRITER_REFINE` và đổi `MODEL_PLANNING` trong `.env.example`.
- [ ] **Step 4: Chạy toàn bộ pytest**, mong đợi xanh.
- [ ] **Step 5: Commit** `feat(writer): editing model and cluster settings`.

### Task 2: Module áp sửa an toàn

**Files:**
- Create: `apps/writer/writer/refine.py`
- Test: `apps/writer/tests/test_refine.py`

**Interfaces:**
- Consumes: `writer.models.ReviewEdit` (fields `section_index`, `quote`, `replacement`, `reason`, `kind`), `writer.parts.Part(index, text, complete)`.
- Produces: `is_safe(edit: ReviewEdit, article_text: str) -> bool` và `apply_edits(parts: list[Part], edits: list[ReviewEdit]) -> tuple[list[Part], list[ReviewEdit]]` (các phần sau sửa, các sửa đã áp). Bản nháp đầy đủ để tham khảo: `docs/superpowers/plans/assets/refine.py.draft`; có thể dùng lại và sửa theo test.

- [ ] **Step 1: Viết test lỗi** trong `tests/test_refine.py`, mỗi ca một hàm:
  - `test_deleting_a_repeated_sentence_is_applied`: sửa `replacement=""` kind `lap_y` xóa đúng câu, phần khác giữ nguyên, trả về 1 sửa đã áp.
  - `test_a_quote_that_is_not_in_the_section_is_skipped`.
  - `test_a_replacement_that_adds_a_new_number_is_rejected`: quote "Màng dày 20 micron." replacement "Màng dày 25 micron." (25 không có trong bài) bị bỏ; replacement dùng số đã có trong bài thì được.
  - `test_a_replacement_that_adds_a_promise_is_rejected`: thêm "cam kết" hoặc "bảo hành" không có trong quote thì bỏ.
  - `test_removing_a_placeholder_is_rejected`: quote chứa `[CẦN BỔ SUNG: giá]`, replacement không chứa thì bỏ.
  - `test_thieu_y_inserts_after_the_quote`: kind `thieu_y` giữ quote và thêm câu sau nó.
  - `test_edits_apply_in_order_and_later_edits_see_earlier_ones`.
- [ ] **Step 2: Chạy** `pytest tests/test_refine.py -q`, mong đợi FAIL.
- [ ] **Step 3: Cài đặt** `refine.py` theo Interfaces. Hằng `PROMISES = ("cam kết","bảo đảm","bảo hành","miễn phí","đảm bảo")`.
- [ ] **Step 4: Chạy toàn bộ pytest**, mong đợi xanh.
- [ ] **Step 5: Commit** `feat(writer): safe application of whole-article edits`.

### Task 3: Viết theo cụm, cụm sau đọc các mục trước

**Files:**
- Modify: `apps/writer/writer/draft_service.py`, `apps/writer/writer/routes_draft.py`
- Test: `apps/writer/tests/test_draft.py`

**Interfaces:**
- Consumes: `Settings.writer_cluster` (Task 1).
- Produces:
  - `section_packet(doc: dict, index: int, written: Sequence[tuple[str, str]] = ()) -> str`: khi `written` không rỗng, thêm khối `Các mục đã viết (đọc để không nhắc lại, dùng đúng tên gọi đã dùng):` và mỗi cặp `(heading, text)` dạng `## heading` rồi `text`, đặt trước dòng "Các mục khác đã lo".
  - `DraftService.__init__(..., cluster: int = 2)`; `_stream(doc, index, cached, written=())`, `_write_part(doc, index, cached, events, stop, written=())`, `_faq(doc, cached, written=())` (câu hỏi kèm khối "Các mục đã viết").
  - `generate`: các mục chia cụm `cluster` theo thứ tự; mỗi cụm chạy song song trong pool, xong hết mới sang cụm sau; `written` của cụm = các mục đã xong có chữ, theo thứ tự dàn ý. Mở bài (`INTRO`) và FAQ chạy ở làn cuối cùng với `written` là toàn bộ thân bài. Sự kiện SSE (`section_start`, `delta`, `section_end`, `status`) giữ nguyên định dạng; `status` đầu: `AI đang viết N phần theo cụm, cụm sau biết các mục trước đã viết gì`.
  - `regenerate`: `written` là chữ hiện có của các mục khác (không gồm mục đang viết lại, có thể gồm mở bài ở cuối).
  - `routes_draft.py`: truyền `s.settings.writer_cluster` vào `DraftService`.

- [ ] **Step 1: Viết test lỗi** trong `tests/test_draft.py` (dùng client giả sẵn có, ghi lại nội dung `user` của từng lần gọi):
  - `test_a_later_cluster_prompt_contains_the_text_of_earlier_sections`: dàn ý 4 mục, `cluster=2`; prompt của mục 3 chứa chữ do mục 1 và 2 viết, prompt của mục 1 thì không.
  - `test_the_intro_is_written_after_the_body_and_sees_it`: prompt mở bài chứa chữ của cả thân bài.
  - `test_cluster_one_runs_sections_one_by_one`: `cluster=1`, mục i+1 thấy chữ mục i.
  - `test_a_failed_section_does_not_block_the_next_cluster`: mục 1 lỗi không có chữ, cụm sau vẫn viết và bài vẫn lưu.
  - `test_section_packet_lists_written_sections_before_the_others`: gói có khối `Các mục đã viết` khi có `written`, không có khi rỗng.
  - `test_regenerate_sees_the_other_sections_text`.
- [ ] **Step 2: Chạy** các test mới, mong đợi FAIL.
- [ ] **Step 3: Cài đặt** như mục Interfaces. Dùng cùng `ThreadPoolExecutor` và hàng đợi sự kiện hiện có; chỉ đổi cách đưa việc vào theo làn.
- [ ] **Step 4: Chạy toàn bộ pytest**, sửa các test cũ chỉ khi chúng giả định "mọi phần bắt đầu cùng lúc".
- [ ] **Step 5: Commit** `feat(writer): write sections in clusters that see what was written before`.

### Task 4: Lượt biên tập cả bài

**Files:**
- Modify: `apps/writer/writer/draft_service.py`, `apps/writer/writer/routes_draft.py`
- Test: `apps/writer/tests/test_draft.py`

**Interfaces:**
- Consumes: `refine.apply_edits` (Task 2), `Settings.writer_refine` và task `"refine"` (Task 1), `ReviewEdits` từ `writer.models`, `task-refine.md`, `generate` theo làn (Task 3).
- Produces: `DraftService.__init__(..., refine: bool = True)`; `DraftService._refine(article, doc, parts: list[Part], faq: list[dict]) -> tuple[list[Part], list[ReviewEdit]]`. Trong `generate`, sau khi lưu bản gốc ghi chú `"AI viết bài"`: nếu `refine` bật, phát `status` `AI đang biên tập cả bài`; gọi `self.llm.json_call("refine", load_prompt("writer", task="refine"), cached, data, ReviewEdits, 2500)` với `data` là `tagged("du_lieu", ...)` gồm mỗi phần `[mục i] heading (dự kiến N từ, đang M từ)` kèm chữ (mở bài là `[mục -1] Mở bài`); chạy `apply_edits`; nếu có sửa đã áp: ghép lại bài, `self.check(...)`, lưu phiên bản mới (author `ai`, ghi chú `AI biên tập: N chỗ`), phát `refined`, rồi `report` của bản cuối và `done`. Nếu `LlmError`/`BeError` hoặc không có sửa: giữ bản gốc, phát `status` rồi `report`, `done` như cũ.
- `routes_draft.py`: truyền `s.settings.writer_refine`.

- [ ] **Step 1: Viết test lỗi** trong `tests/test_draft.py`:
  - `test_refine_applies_edits_and_saves_a_second_version`: client giả trả `ReviewEdits` xóa một câu lặp; có 2 phiên bản `draft` (gốc, "AI biên tập: 1 chỗ"), bài hiện tại không còn câu đó, có sự kiện `refined` với `applied == 1`.
  - `test_the_original_version_stays_restorable`: phiên bản gốc còn nguyên chữ ban đầu.
  - `test_a_refine_failure_keeps_the_original_and_still_finishes`: gọi refine ném `LlmError` thì chỉ có 1 phiên bản, `done` vẫn phát, không có `refined`.
  - `test_unsafe_edits_are_not_applied`: sửa thêm số mới bị bỏ, không có phiên bản thứ hai.
  - `test_refine_off_makes_no_call`: `refine=False` thì không có lần gọi task `refine`.
  - `test_the_refine_prompt_lists_planned_and_actual_words`.
- [ ] **Step 2: Chạy** các test mới, mong đợi FAIL.
- [ ] **Step 3: Cài đặt** như mục Interfaces.
- [ ] **Step 4: Chạy toàn bộ pytest**, mong đợi xanh.
- [ ] **Step 5: Commit** `feat(writer): whole-article edit pass applied as its own version`.

### Task 5: Thông báo "AI đã biên tập" ở màn viết bài

**Files:**
- Modify: `apps/web/src/app/writing/[id]/_utils/draft-stream.ts`, `apps/web/src/app/writing/[id]/_components/draft-editor.tsx`
- Test: `apps/web/src/app/writing/[id]/_utils/draft-stream.test.ts`

**Interfaces:**
- Produces: `refineNotice(applied: number): string` trong `draft-stream.ts`: `0` trả `""`; `N > 0` trả `AI đã biên tập ${N} chỗ (bỏ lặp ý, cắt dài dòng). Bấm "Lịch sử bản" để quay về bản trước khi biên tập.`. Trong `draft-editor.tsx`, ở hàm xử lý sự kiện của `stream.run` (gần dòng 205), khi `name === "refined"` ghi `applied` từ `data`; khi nhận `done`, truyền `refineNotice(applied)` làm tham số `notice` của `replace(next, notice)` nếu không rỗng (nối sau thông báo hiện có, không đè). Không đổi bố cục khác.

- [ ] **Step 1: Viết test lỗi** trong `draft-stream.test.ts`: `refineNotice(0) === ""`, `refineNotice(3)` chứa `3 chỗ` và `Lịch sử bản`.
- [ ] **Step 2: Chạy** `cd apps/web && npx vitest run src/app/writing`, mong đợi FAIL.
- [ ] **Step 3: Cài đặt** như Interfaces.
- [ ] **Step 4: Chạy** `npx vitest run`, `npx tsc --noEmit`, và `npx eslint "src/app/writing/[id]/_utils/draft-stream.ts" "src/app/writing/[id]/_utils/draft-stream.test.ts" "src/app/writing/[id]/_components/draft-editor.tsx"`, mong đợi 0 lỗi.
- [ ] **Step 5: Commit** `feat(web): tell the user when the AI edited the article`.

---

## Parallel run

| Wave | Task | Model (exact `provider/model#variant`) | Fallback chain | Files it owns | Verify command |
|---|---|---|---|---|---|
| 1 | 1 Cấu hình model và cụm | opencode-go/glm-5.3-flash | glm-5.3 > hy4 > minimax-m4 > qwen4-max | apps/writer/writer/config.py, apps/writer/writer/llm.py, apps/writer/.env.example, apps/writer/tests/test_llm.py | cd apps/writer && PYTHONUTF8=1 PYTHONPATH=. E:/tool/apps/writer/.venv/Scripts/python.exe -m pytest -q |
| 1 | 2 Module áp sửa an toàn | opencode-go/glm-5.3-flash | glm-5.3 > hy4 > minimax-m4 > qwen4-max | apps/writer/writer/refine.py, apps/writer/tests/test_refine.py | cd apps/writer && PYTHONUTF8=1 PYTHONPATH=. E:/tool/apps/writer/.venv/Scripts/python.exe -m pytest -q |
| 2 | 3 Viết theo cụm | opencode-go/glm-5.3-flash | glm-5.3 > minimax-m4 > qwen4-max > hy4 | apps/writer/writer/draft_service.py, apps/writer/writer/routes_draft.py, apps/writer/tests/test_draft.py | cd apps/writer && PYTHONUTF8=1 PYTHONPATH=. E:/tool/apps/writer/.venv/Scripts/python.exe -m pytest -q |
| 2 | 5 Thông báo trên web | opencode-go/glm-5.3-flash | glm-5.3 > hy4 > minimax-m4 > qwen4-max | apps/web/src/app/writing/[id]/_utils/draft-stream.ts, apps/web/src/app/writing/[id]/_utils/draft-stream.test.ts, apps/web/src/app/writing/[id]/_components/draft-editor.tsx | cd apps/web && npx vitest run && npx tsc --noEmit |
| 3 | 4 Lượt biên tập cả bài | opencode-go/glm-5.3-flash | glm-5.3 > minimax-m4 > qwen4-max > hy4 | apps/writer/writer/draft_service.py, apps/writer/writer/routes_draft.py, apps/writer/tests/test_draft.py | cd apps/writer && PYTHONUTF8=1 PYTHONPATH=. E:/tool/apps/writer/.venv/Scripts/python.exe -m pytest -q |

Concurrency cap: 2
Integration check after each wave: writer `PYTHONUTF8=1 python -m pytest -q` (venv chính), web `npx vitest run && npx tsc --noEmit`, API không đổi. Sau wave 3: chạy lại bài #16 với bản đầy đủ và so (số lặp ý, số từ, cảnh báo, chi phí).

Quyết định tách và gộp:
- Task 3 và 4 cùng sửa `draft_service.py` và `routes_draft.py`, nên xếp liên tiếp (wave 2 rồi 3), Task 4 dùng lại hàm theo làn của Task 3.
- Task 5 độc lập vì chỉ phụ thuộc tên sự kiện `refined` đã cố định ở "Ràng buộc chung"; chạy cùng wave 2.
- Task 1 và 2 không chung file nên chạy song song ở wave 1.
- Task 3 và 4 là logic đồng thời nên dùng glm-5.3-flash, leo thang lên glm-5.3 nếu review không qua, không phải critical vì mọi hành vi đều có test.
