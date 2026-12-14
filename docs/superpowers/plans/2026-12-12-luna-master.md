# Hupuna SEO · Kế hoạch triển khai tổng thể cho GPT‑6 Luna

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Từ một từ khóa hoặc cụm đã chọn, tạo đúng loại bài, đến đúng câu sai trong một lần nhấn và xuất bản HTML đã duyệt với dữ kiện có căn cứ.

**Architecture:** Giữ Next.js → proxy → NestJS → FastAPI. Nest quản lý nghiên cứu từ khóa và luật, writer lưu phiên bản và sinh bài, shared nối hợp đồng. Chỉ mở rộng các trường tương thích ngược, không thêm lượt AI bắt buộc.

**Tech Stack:** Next.js App Router, TypeScript, Tailwind, Vitest, NestJS, Jest, Zod, Python, FastAPI, pytest, MongoDB.

**Spec:** [Thiết kế đã duyệt ở 2a07e1c](../specs/2026-12-12-writing-research-master-design.md). Đọc cùng [mẫu đo](2026-12-12-pipeline-baseline-template.md), [mục tiêu pipeline](../specs/2026-12-12-pipeline-upgrade-design.md), CLAUDE.md và AGENTS.md.

## Global Constraints

- Người thực hiện và reviewer độc lập dùng `gpt-6-luna`, `reasoning_effort=xhigh`. Mỗi task giao một chủ sở hữu. Đọc master và phần liên quan trước khi sửa. Đây là tài liệu giao việc, các checkbox đều chưa thực hiện.
- Dùng PowerShell trong terminal ẩn, không bật Git Bash. Các lệnh bên dưới chạy riêng tại gốc repo, trừ khi ghi thư mục khác. Kiểm tra trực quan bằng phiên được phép và fixture cục bộ. Không đọc .env, không ghi WordPress, không đưa tên nhà cung cấp lên UI.
- Giữ màu Hupuna, tiếng Việt, gl=vn/hl=vi, phiên bản AI gốc, editedBy/editedAt và khôi phục. Luôn xác nhận số mục sẽ mất trước khi ghi đè. Chỉ xuất phiên bản mới nhất đã được người dùng duyệt.
- Không đổi DB, thêm provider hay tự mua lượt. Chi phí phát sinh mặc định 0. Dùng stub/cache khi triển khai, xác nhận ngân sách trước benchmark thật. Không gắn số liệu giả lập cho kết quả thật.
- Không dùng git add toàn repo. Ghi nhận bốn file đang sửa tại mốc lập kế hoạch gồm globals.css, article-header.tsx, editor.tsx, use-autosave.ts. Đối chiếu lại khi bắt đầu, không reset. Loại npm/ và tmp/ khỏi phạm vi. Mỗi commit theo đường dẫn chỉ chứa thay đổi thuộc task, không tự push.

## Review Focus

1. Nhóm từ cụm đã biến mất sau đồng bộ phải yêu cầu chọn lại, không tự chuyển sang sản phẩm khác (F1).
2. Đọc URL A chậm hơn B hoặc người dùng gõ khi đợi phải giữ kết quả B và chữ vừa gõ (F2).
3. Đổi loại rồi đổi lại không để trường ẩn rơi vào payload hay mất dữ liệu đã nhập (F1).
4. Một thay đổi prompt hệ thống có thể đổi hash dù không gửi ra ngoài. Đối chiếu request thật trong bộ giả lập, không chỉ file (P3).
5. Thiếu số liệu hoặc chậm quá hạn không được ghi chi phí bằng 0 hay kết luận đạt (B0, L9, G10).

---

## Đường triển khai và quyền sở hữu

| Phase | Nơi thực hiện | Điều kiện ghép |
|---|---|---|
| 0 | B0 dưới đây | Giữ mốc 9884542 và diff cục bộ riêng. Đo UI trên bản render được, gắn rõ revision. |
| 1 | F1–F3 dưới đây | Có thể làm song song phần định vị lỗi. Ghép phần sửa header của editor trước F3. |
| 2 | [Editor, điều hướng lỗi, duyệt và xuất](2026-12-12-luna-editor.md) | Ưu tiên sửa thẻ đóng thừa, khớp layout, đọc target trước khi ghi. |
| 3 | P3 dưới đây | Chốt ma trận trước khi thay prompt. Giữ bản đầu ra gốc trước khi tinh chỉnh. |
| 4–6 | [Writer, chứng cứ, dàn ý và tiếng Việt](2026-12-12-luna-writer.md) | Chứng cứ → phạm vi H2 → biên tập. Ghép phần editor chạm cùng file trước. |
| 7–8 | [Từ khóa, intent và đối thủ](2026-12-12-luna-research.md) | Làm 7 song song 4–6. Nối 8 sau 5 và 7. |
| 9 | L9 dưới đây | So thời gian, token, số lượt sau khi ghép hai luồng. |
| 10 | G10 dưới đây | Đối chiếu cặp và nghiệm thu người dùng trước quyết định phát hành. |

Chủ tích hợp editor quản lý globals.css, editor.tsx, article-header.tsx và thay đổi target trong shared. Chủ Writer nhận lại shared, draft_service.py, edit_service.py và outline-editor.tsx sau khi phần editor tương ứng đã ghép. Chủ research giao dữ liệu đối thủ cho Writer, không tự sửa cùng file Python. Tách commit cho hợp đồng đọc cũ và cho hành vi ghi mới. Không khóa toàn bộ UI vì chưa có điểm Marketing.

## Bản đồ file của các task chung

- Tạo docs/superpowers/reports/luna-baseline.md và luna-release.md để ghi số liệu đã khử thông tin riêng. Tạo apps/writer/writer/evaluation.py và apps/writer/tests/test_evaluation.py chỉ để tính điểm offline, không đưa vào API.
- Trong apps/web/src/app/writing/ tạo _utils/article-form.ts và _utils/article-form.test.ts. Sửa _components/new-article.tsx, style-fields.tsx, research-mode-field.tsx. Dùng lại _utils/article-contract.ts, intent-pick.ts và parseWritingQuery từ research/[id]/_utils/pick-plan.ts.
- Trong apps/web/src/app/writing/[id]/ sửa _components/article-header.tsx, outline-editor.tsx, title-meta.tsx, outline-section.tsx, brief-card.tsx. Dùng lại _utils/outline-ops.ts và bổ sung ca trong _utils/outline-ops.test.ts.
- Tạo docs/superpowers/reports/luna-prompt-matrix.md. Rà apps/writer/writer/{prompts,llm,research_service}.py và apps/api/src/core/llm/ai-call.service.ts với tests/test_prompts.py, tests/test_llm.py của writer và ai-call.service.spec.ts cạnh service.
- Đo giới hạn tại apps/api/src/modules/keyword-research/{collect.service.ts,collect.spec.ts}, apps/api/src/core/search/{suggest.client.ts,keywordtool.client.ts} và apps/api/src/core/llm/provider-chain.spec.ts. Không thay code đang đạt chỉ để đổi cấu trúc.

### B0 · Mốc kỹ thuật và cách chấm

**Giao diện** — `weighted_score(scores: dict[str, float]) -> float` theo thứ tự accuracy 25, intent 20, vietnamese 15, depth 15, links 10, onpage 10, brand 5. Mỗi điểm 0–5. Không làm tròn trước so sánh.

- [ ] Trong test_evaluation.py viết test_weighted_score với `assert weighted_score(dict.fromkeys(keys, 3)) == 60`, `assert weighted_score({**dict.fromkeys(keys, 0), "accuracy": 5}) == 25`. Thiếu khóa, NaN hoặc ngoài khoảng phải raise ValueError.
- [ ] Tại apps/writer chạy `python -m pytest tests/test_evaluation.py -q`. Ban đầu thiếu hàm. Viết hàm trong evaluation.py, tính tổng điểm nhân trọng số chia 5, chạy lại phải đạt.
- [ ] Lưu trong luna-baseline.md mã phiên bản, model, prompt hash, trạng thái cache, thời lượng từng bước và tổng, token, lượt, lỗi, credit, HTML đã lọc hoặc mã tham chiếu nội bộ. Tách đo gốc với bản sửa cú pháp. Chỉ ghi số thực đã quan sát.
- [ ] Chuẩn bị 12 đề điều chỉnh, 3 mỗi loại và 6 bộ từ khóa (hai bộ cho mỗi cỡ 1/3/5 seed). Marketing xác nhận nhãn. Người chấm độc lập giữ 8 đề còn lại, 2 mỗi loại, ngoài Git. Khóa đầu vào, model, nguồn, phiên bản trước đổi prompt. Khi chưa có dữ liệu thật, ghi rõ phần còn thiếu và dùng fixture riêng cho kiểm tra kỹ thuật.
- [ ] Commit theo file B0 với thông điệp `chore(eval): capture SEO baseline and scoring rules`.

### F1 · Một nguồn dữ liệu cho tóm tắt và gửi form

**Giao diện** — Trong article-form.ts dùng `ArticleCreate` từ shared. `type ArticleForm = Omit<ArticleCreate, "groupId" | "intent" | "intents"> & { groupId: number | null; intents: Intent[] }`. `prepareArticle(form: ArticleForm, groupIds: readonly number[]): {ok:true; data:ArticleCreate} | {ok:false; field:keyof ArticleForm; message:string}`. Dùng parseArticleCreate và kiểm lại pageType, sourceUrl sau lớp tương thích.

- [ ] Trong article-form.test.ts lập bảng ba pageType × researchMode bật/tắt. `expect(prepareArticle({...form,groupId:99},[1])).toMatchObject({ok:false,field:"groupId"})` với blog thường. Với rewrite hợp lệ mong groupId 0, URL đã trim. Research gửi facts rỗng, groupId 0. Blog thường gửi facts đã nhập và URL null. Kiểm tra `expect(form.facts).toBe(original)` sau khi đổi qua lại.
- [ ] Chạy `npm run test -w @seo/web -- article-form.test.ts` thấy thiếu prepareArticle. Viết hàm thuần theo bảng trên. Giữ intent đầu là chính, 1–3 intent khác nhau, 30 từ phụ, 10 câu hỏi, facts 2.000 ký tự, 500–3.000 từ và H2 tự động hoặc 4–8. Map lỗi schema về trường cụ thể.
- [ ] Trong new-article.tsx đưa nhóm bắt buộc, kiểu bài, từ khóa, mục đích và cờ nghiên cứu ra ngoài phần gập. Hiển thị mặc định khi chưa có prefill. Không dùng nhóm đầu thay nhóm mất. Khi catalog đang tải, lỗi hoặc trống, hiển thị đúng trạng thái và cách thử lại hoặc đi đồng bộ. Cho phép luồng không cần nhóm tiếp tục.
- [ ] Dùng chính kết quả prepareArticle để tóm tắt và POST. Đặt lựa chọn tay trên prefill, prefill trên mặc định. Đổi intent chính chuyển nó lên đầu và giữ các mục còn lại. Nêu rõ facts không được gửi trước khi bật nghiên cứu. Khi đóng tùy chỉnh vẫn thấy giọng, độ dài, H2/H3, số từ phụ và câu hỏi. Lỗi mở đúng vùng rồi focus trường đầu.
- [ ] Chạy lại lệnh trên cùng `npm run test -w @seo/web -- intent-pick.test.ts article-contract.test.ts`. Mong tất cả đạt. Thử chuyển cụm có nhiều intent và tạo từ một từ khóa. Commit `feat(web): align article choices with submitted data`.

### F2 · Xem trước URL và gửi đúng một lần

**Giao diện** — article-form.ts xuất `canApplyPreview(sent: number, latest: number, source: string, current: string, type: PageType): boolean`. new-article.tsx dùng RewritePreviewSchema, số thứ tự request và khóa gửi đồng bộ bằng ref.

- [ ] Trong article-form.test.ts viết `expect(canApplyPreview(1,3,a,a,"rewrite")).toBe(false)` cho A→B→A. Cùng phiên, URL đã trim khớp và đúng rewrite mới trả true. Chuyển blog phải false.
- [ ] Chạy `npm run test -w @seo/web -- article-form.test.ts` thấy thiếu hàm. Cài kiểm tra trên, tăng số thứ tự cả khi gõ URL hoặc rời rewrite. Chặn cả lỗi cũ, preview cũ và finally cũ tắt spinner của request mới. Chỉ điền gợi ý khi ô còn trống và chưa được người dùng sửa từ lúc gửi.
- [ ] Chặn double click và Enter liên tiếp trước await. Khi đã tạo nhưng trùng tiêu đề, hiển thị link bài cũ và mở id vừa tạo, không tạo lại. Lỗi giữ form, mở khóa để thử lại. Không khóa luồng tạo vì preview tùy chọn khi URL hợp lệ.
- [ ] Chạy lại lệnh F2 phải đạt. Dùng phản hồi giả lập A chậm hơn B, gõ từ khóa khi chờ và gửi hai lần. Mong giữ chữ mới, chỉ hiện B và đúng một POST tạo bài. Commit `fix(web): ignore stale rewrite previews and duplicate submits`.

### F3 · Dàn ý và đổi kiểu sau khi tạo

**Giao diện** — article-form.ts xuất `prepareTypeChange(pageType: PageType, researchMode: boolean, sourceUrl: string): ReturnType<typeof ArticleTypeBodySchema.safeParse>`. Dùng ArticleTypeBodySchema của shared. Giữ OutlineDoc.chosenTitle và outline.sections. Chờ task header ghép xong.

- [ ] Thêm `expect(prepareTypeChange("rewrite",false,"").success).toBe(false)` và kiểm URL chuyển blog thành null. Trong outline-ops.test.ts đổi thứ tự hai H2 bằng thao tác có sẵn, kiểm H3 đi cùng cha, nội dung sửa tay và tiêu đề đã chọn vẫn giữ.
- [ ] Chạy `npm run test -w @seo/web -- article-form.test.ts outline-ops.test.ts` để ghi ca đỏ. Trong ArticleTypeControls dùng state nháp, nhập URL trước khi lưu, hủy khôi phục giá trị đã lưu. Chờ lưu editor rồi PUT một lần. Không ghi đè snapshot mới bằng phản hồi cũ.
- [ ] Trong outline-ops.ts thêm `moveHeadingGroup(doc: OutlineDoc, from: number, to: number): OutlineDoc` cho H2. Di chuyển cả dải tới trước H2 kế tiếp. Đích là nhóm chứa dòng được thả, chèn trước nhóm khi đi lên, sau nhóm khi đi xuống. Trong cùng nhóm giữ nguyên. Nút lên/xuống chọn H2 liền kề. H3 đơn lẻ vẫn dùng moveSection. Giữ nguyên dữ liệu từng mục. Kiểm `expect(moveHeadingGroup(doc,0,2).outline.sections.map(s=>s.heading)).toEqual(["B","B1","A","A1"])` với thứ tự ban đầu A,A1,B,B1.
- [ ] Trong OutlineEditor đặt tiêu đề đang chọn và danh sách H2/H3 trước chi tiết phụ. Cho mở từng mục để sửa, giữ đủ ba title, meta, slug, FAQ, brief, từ khóa, trợ lý, thêm/xóa/di chuyển và mục lỗi. Khi tạo lại, đếm mục sửa so bản AI đã lưu, nếu không có mốc thì nêu tổng mục có nguy cơ thay thế, không đoán số đã sửa. Hủy phải giữ nguyên nội dung. Duyệt chỉ sau lưu và không còn lỗi chặn.
- [ ] Chạy lại lệnh F3, kiểm sửa → đổi kiểu → hủy → quay lại và kiểm URL sai không sinh PUT. Commit `feat(web): stage article settings and simplify outline review`.

### P3 · Kiểm soát prompt thực sự được gửi

**Giao diện** — Mỗi dòng luna-prompt-matrix.md có task, call site, file hệ thống, file tác vụ, dữ liệu được phép, dạng output, luật kiểm, retry, dự phòng, version, ví dụ đạt/trượt. Python giữ `load_prompt(name, directory, task) -> Prompt`, Nest giữ `AiCallService`.

- [ ] Kiểm kê bằng `rg -n 'load_prompt\(|promptFile:|runWithFixes' apps/writer/writer apps/api/src`. Bao gồm đường gọi ngoài adapter của research_service, prompt khai báo động và judge. Đối chiếu với `rg --files apps/writer/prompts apps/api/prompts`. Đánh dấu file chưa có nơi gọi, không sửa nhầm file.
- [ ] Trong test_prompts.py đổi lần lượt nội dung hệ thống và task ở thư mục tạm, `assert before.version != after.version`. Trong test_llm.py bắt payload giả và kiểm `assert request["messages"][0]["content"].count(marker) == 1`. Với research kiểm riêng payload web search chứa đúng chỉ dẫn nguồn và dấu phân cách bài cũ. Không ép đưa toàn bộ planner vào yêu cầu web search. Nest spec kiểm hash đổi khi file đổi, giữ nguyên khi chỉ thay seed.
- [ ] Tại apps/writer chạy `python -m pytest tests/test_prompts.py tests/test_llm.py -q`, tại gốc chạy `npm run test -w @seo/api -- ai-call.service.spec.ts --runInBand`. Xác định chênh lệch giữa hash và nội dung gửi. Giữ ca đã đạt làm bảo vệ.
- [ ] Chỉ sửa đường gọi lệch. Hash chỉ dẫn tĩnh đã gửi, không đưa input biến động vào phiên bản. Giữ phần dùng chung trước phần riêng để tận dụng cache. Giữ JSON có schema cho output cấu trúc, stream cho nội dung. Nếu JSON sai, retry có mục tiêu trong hạn hiện hành. Dữ liệu từ trang ngoài không được điều khiển tác vụ.
- [ ] Gắn cho từng dòng ví dụ ngành bao bì, nguồn thiếu, dữ kiện trái nhau, số kèm đơn vị, đầu ra rỗng và quy tắc không bịa. Đối chiếu writer, task-section, task-refine, task-review với WR-49 và SEO checklist trước khi đổi quy tắc từ phụ. Giao sửa prompt cụ thể cho phase 4–8. Chạy lại hai lệnh P3 phải đạt. Commit `chore(ai): map and verify effective prompt versions`.

### W6b · Khép kín prompt viết, sửa và xuất

**Giao diện** — Sau Writer Task 2, dùng lại `section_packet` trong apps/writer/writer/draft_service.py với dữ liệu mục đã phân bổ. Giữ schema hiện có cho FAQ, Ideas, ReviewEdits và gợi ý link. Không thêm lượt gọi. Chủ Writer phụ trách phần Python của Research Task 4. Khi build_brief trả bốn giá trị, cập nhật mọi nơi giải nén kể cả apps/writer/tests/test_brief.py. Cùng một lượt chỉ gọi competitor_handoff một lần, truyền kết quả tới _question. Handoff rỗng vẫn viết bình thường.

- [ ] Tại apps/writer thêm ca trong tests/test_draft.py, test_outline.py, test_edit.py, test_ideas.py và test_export.py. Bắt request từ client giả. Hai mục A, B cùng nhắc vật liệu nhưng chỉ A giải thích sâu. Kiểm `assert detail_a not in packet_b_required`, `assert handoff_calls == 1` với lượt hợp lệ và 0 khi nhập trực tiếp. Khi paraphrase thiếu cụm phụ, WR-49 vẫn W. Chấp nhận đề xuất cũ sau khi đổi số phải bị từ chối.
- [ ] Chạy `python -m pytest tests/test_brief.py tests/test_outline.py tests/test_draft.py tests/test_edit.py tests/test_ideas.py tests/test_export.py -q`, ghi các ca trượt. Đối chiếu prompt đã render với ma trận P3, không coi mock là bằng chứng văn phong tốt.
- [ ] Trong apps/writer/prompts sửa writer.md, task-intro.md, task-section.md, task-faq.md và task-outline-edit.md. Thay yêu cầu chèn nguyên văn mọi cụm bằng ưu tiên trả lời câu hỏi và giữ luật từ chính. Giữ thông số có nguồn, cấm lấy số từ ví dụ. Cho phép nhắc ngắn ý của mục khác. Kiểm bốn kiểu trong spec, kể cả nghiên cứu kết hợp viết lại.
- [ ] Sau Writer Task 3 đồng bộ task-review.md, task-edit.md, task-section-fix.md, task-drop-missing.md và writer/edit_service.py. Dùng chung kiểm chứng sau sửa và viết lại. Giữ chữ người dùng khi đề xuất lỗi. Không bỏ dấu thiếu chỉ để qua luật. Đề xuất sửa đoạn phải có đích còn đúng và xem trước.
- [ ] Đồng bộ task-title-ideas.md, task-meta-ideas.md, task-sapo-ideas.md, task-images.md, task-links.md với writer/ideas_service.py, export_service.py và edit_service.py. Kiểm ba góc tiêu đề khác nhau, không thêm lợi ích chưa có, anchor phải còn, URL nằm trong danh sách được phép, không tự chèn URL chứng cứ. Chạy lại lệnh W6b phải đạt. Đối chiếu 12 bài điều chỉnh với mẫu B0 trước khi kết luận. Commit `feat(writer): align Vietnamese drafting and editing prompts with evidence`.

### L9 · Giới hạn thời gian và đo chi phí

**Giao diện** — Giữ API collect đang có. Bảng đo nội bộ theo từng lượt gồm mã lượt, bước, model, promptVersion, cache, durationMs, token vào/ra, số retry, lượt Serper, credit, chi phí hoặc null, số từ hữu ích được xác nhận. Không ghi raw prompt hay key vào báo cáo.

- [ ] Trong collect.spec.ts dùng đồng hồ giả và nguồn không hỗ trợ hủy. Mong `expect(autocompleteMs).toBeLessThanOrEqual(15000)`, `expect(supplementMs).toBeLessThanOrEqual(25000)`, `expect(serperCalls).toBeLessThanOrEqual(10)`. Kiểm riêng 0 lượt nếu không biết hạn mức, tối đa 4 đồng thời và sau 429 chỉ khởi chạy mới khi dưới 1. Không tính request đã bay là request mới.
- [ ] Trong provider-chain.spec.ts mô phỏng nguồn đầu hết ngân sách, `expect(nextProvider).not.toHaveBeenCalled()`. Kiểm cache chậm, 5 seed, kết quả từng seed đến trái thứ tự và phản hồi muộn không làm thay đổi kết quả đã trả.
- [ ] Chạy `npm run test -w @seo/api -- collect.spec.ts provider-chain.spec.ts --runInBand`. Ghi riêng ca đã đạt ở bước 4 cũ. Chỉ sửa phần trượt trong collect, suggest, keywordtool hoặc provider-chain.ts tương ứng. Dùng một hạn chót tuyệt đối cho phần bổ sung. AI dùng thời gian còn lại và giữ từ chưa xác minh ở trạng thái cần xem. Không hứa toàn bộ job xong trong 25 giây.
- [ ] Chạy lại phải đạt. Đo riêng cache nóng/lạnh và thời gian collect toàn phần. So token và số lần gọi theo từng tác vụ, không cộng thời lượng song song thay cho thời gian thực. Chi phí thiếu đơn giá để null. Commit `perf(research): enforce shared supplement budget and record usage`.

### G10 · Nghiệm thu và quyết định phát hành

**Giao diện** — Trong evaluation.py thêm `release_status(metrics: dict[str, float | bool | None]) -> str` trả hold khi có chỉ tiêu bắt buộc trượt, provisional khi thiếu dữ liệu và chưa có lỗi đã biết, ready khi đạt toàn bộ. Ghi từng điều kiện trong luna-release.md.

- [ ] Thêm test_release_status trong test_evaluation.py. Với bộ đạt, `assert release_status(ok) == "ready"`, `assert release_status({**ok,"blindPairs":7}) == "provisional"`, `assert release_status({**ok,"manualEditsLost":1,"blindPairs":7}) == "hold"`. Kiểm đúng biên thời gian và vượt 1 giây.
- [ ] Tại apps/writer chạy `python -m pytest tests/test_evaluation.py -q` thấy thiếu hàm. Cài điều kiện blindPairs=8, scoreDelta>0, accuracyDelta≥0, intentDelta≥0, inventedClaims=0, unverifiedFactsPresentedAsVerified=0, manualEditsLost=0, uiPassed=true, outlineMedianSec≤60, draftRefineMedianSec≤180 cho bài khoảng 2.000 từ, editMinutesMax≤10. Thiếu hoặc không hữu hạn không được coi là đạt. Chạy lại phải qua.
- [ ] So 8 cặp chấm ẩn và 6 bộ từ. Báo từng cặp, trung vị, chậm nhất, tổng đầu cuối, nghiên cứu nguồn riêng, số đoạn lặp, phân cụm sai, tỷ lệ từ hữu ích, ý có căn cứ dùng được, lỗi, token, credit và chi phí. Nếu thiếu ngân sách hay nhãn thật ghi provisional khi chưa phát hiện lỗi, không bù bằng điểm AI.
- [ ] Nghiệm thu từ khóa trực tiếp và từ cụm → dàn ý → sửa → chọn từng lỗi → AI đề xuất → nhận hoặc bỏ → lưu → duyệt → xuất. Kiểm HTML, H1, heading, link, FAQ, alt và metadata Rank Math. Mất mạng, 409, khôi phục bản cũ và sửa sau duyệt phải không xuất nhầm phiên bản.
- [ ] Đo tại 360/390/768/1024/1280/1366/1440/1920px, cao 600 và 768px, zoom 100/125/150/200%, hai bên ngưỡng 880 và 1160px của vùng editor. Ghi số đo thanh đầu, ảnh đã ẩn dữ liệu riêng, vị trí câu trong viewport, số lần nhấn và kết quả bàn phím/Telex. Thử bài 3.000 từ, tiêu đề dài, 0/1/20 lỗi. Một lần nhấn với đích duy nhất, không cuộn tay và không mất đường mở bảng.
- [ ] Nếu lỗi, tắt hoặc hoàn nguyên riêng thay đổi gây lỗi, giữ trình đọc dữ liệu mới và bản người dùng, đo lại cùng ca. Không xóa lịch sử. Commit `docs(eval): record paired SEO results and release decision`. Quyết định ready chỉ là kết quả đánh giá.

## Lệnh giao việc cho Luna

> Đọc thiết kế và master plan này trước. Báo task đang nhận, file sở hữu và phụ thuộc. Bắt đầu bằng B0 và lỗi cú pháp header đã ghi nhận. Giao song song các task không ghi chung file. Mỗi task báo ca trượt trước sửa, kết quả sau sửa, diff theo đường dẫn và giới hạn chưa đo. Reviewer độc lập kiểm tra trước khi đánh dấu xong. Không chạy dịch vụ tính phí, không tự push. Khi chưa có dữ liệu chấm ẩn, hoàn tất phần kỹ thuật và giữ kết luận chất lượng ở mức tạm thời.
