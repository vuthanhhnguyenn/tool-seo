# AGENTS.md

Context cho Codex khi làm việc trong repo này. Đọc hết file trước khi code.

## Dự án là gì

Tool SEO nội bộ cho Hupuna (công ty bán bao bì: hộp carton, băng keo, màng PE...). Người dùng là team marketing. Tool đi từ vài từ khóa gốc tới danh sách bài nên viết, rồi tới từng bài viết chuẩn SEO.

- Website công ty chạy WordPress + plugin Rank Math.
- Hiện là dự án cá nhân của một intern, làm để trình bày. Ưu tiên ra được bài viết chuẩn SEO trước, các phần khác sau.
- Ngôn ngữ nội dung: tiếng Việt. Thị trường: Google Việt Nam (gl=vn, hl=vi).
- Giao diện: đọc `docs/design/README.md` trước khi làm hoặc sửa bất cứ thứ gì người dùng nhìn thấy. `apps/web/src/app/_utils/ui-standard.test.ts` chặn màu thô và trang bị bó hẹp.

## Stack

- Frontend: Next.js (App Router) + TypeScript. Deploy Vercel (gói Hobby trong giai đoạn cá nhân).
- Backend: Nest.js + TypeScript, chạy local trên máy dev.
- Job queue: BullMQ + Redis. Mọi việc lâu (lấy SERP hàng loạt, đọc trang đối thủ, gọi AI viết bài) chạy dưới dạng job nền, FE theo dõi tiến độ.
- FE gọi BE qua Cloudflare Tunnel. Hiện dùng Quick Tunnel (URL đổi mỗi lần chạy, `npm run tunnel` tự cập nhật Vercel); chuyển sang named tunnel khi có tên miền.
- Trình duyệt không gọi BE trực tiếp: Next.js proxy ở server (`/api/be/*`). BE tắt CORS, bảo vệ bằng API key.
- Đăng nhập đã viết sẵn nhưng đang tắt (`AUTH_ENABLED`). Tích hợp khi có nhiều người dùng.
- Database: MongoDB Atlas dùng chung cho cả team, driver `mongodb`. Monorepo npm workspaces: `apps/web`, `apps/api`, `packages/shared`.



- Hỏi trước khi chọn thư viện lớn, database, hoặc thay đổi kiến trúc.
- Secret (API key) chỉ để trong `.env`, không commit. Có `.env.example`.
- Làm theo thứ tự ưu tiên: giai đoạn C chạy được với một từ khóa trước, rồi mới tới A và B.
- Viết test cho phần logic thuần: chuẩn hóa URL, phân cụm, rule engine onpage.


# GLOBAL RULES

Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:

- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:

- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:

- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:

- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:

```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

---

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.
## 5. Preserve Existing Work

- Inspect relevant files and git status before making changes.
- Treat existing uncommitted changes as intentional user work.
- Never revert or overwrite unrelated changes.
- Never run destructive Git commands without explicit permission.
- Do not commit, push, merge, or switch branches unless requested.
- Do not modify environment variables, secrets, or credentials unless requested.

## 6. Resource Awareness

- Reuse existing development servers when possible.
- Check whether a port is already in use before starting a server.
- Do not start duplicate servers or background processes.
- Run targeted tests before running expensive full test suites.
- Avoid unnecessary dependency installation and full project rebuilds.
- Stop only temporary processes that you started and no longer need.
- Never terminate unrelated user processes or services.

## 7. Communication and Reporting

- Respond in Vietnamese by default.
- Keep code, identifiers, and technical documentation consistent
  with the existing project language.
- Be concise and technically precise.
- Distinguish verified facts from assumptions.
- Never claim that a test passed unless it was actually executed.

## 8. Autonomous Execution

- For low-risk, reversible decisions, make reasonable assumptions
  and proceed without asking unnecessary questions.
- Ask for clarification only when ambiguity materially affects
  correctness, architecture, security, or data integrity.
- Continue independently until the task is completed or a genuine
  blocker is encountered.
- Do not repeatedly request confirmation for routine development tasks.
- Avoid unnecessary repository-wide scans and excessive context gathering.
- Keep explanations concise and prioritize implementation.

After completing a coding task, summarize:

- What changed.
- Which files were modified.
- Tests and verification performed.
- Remaining issues or limitations, if any.

When working in `E:\tool`, read `E:\tool\CLAUDE.md` for project context and constraints.
