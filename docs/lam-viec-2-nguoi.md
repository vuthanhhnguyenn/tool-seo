# Làm việc 2 người trên cùng dự án

## Ai phụ trách gì

| | Nghiên cứu từ khóa (bước 2–4) | Nghiên cứu đối thủ (bước 8–9) |
|---|---|---|
| API | `apps/api/src/modules/keyword-research/` | `apps/api/src/modules/competitor-research/` |
| Prompt | `apps/api/prompts/keyword-research/` | `apps/api/prompts/competitor-research/` |
| Bảng database | `modules/keyword-research/db/schema.ts` | `modules/competitor-research/db/schema.ts` |
| Migration | `apps/api/drizzle/keyword-research/` | `apps/api/drizzle/competitor-research/` |
| Lệnh tạo migration | `npm run db:generate:keyword -w @seo/api` | `npm run db:generate:competitor -w @seo/api` |
| Web | `apps/web/src/app/research/` | `apps/web/src/app/competitors/` |
| Kiểu dữ liệu dùng chung với web | `packages/shared/src/keyword.schema.ts` | `packages/shared/src/competitor.schema.ts` |
| Hàng đợi | `RESEARCH_QUEUE` | `COMPETITOR_QUEUE` |

Module đối thủ, hàng đợi, trang web và menu đã được khai báo sẵn. Chỉ cần viết thêm trong thư mục của mình.

## Viết bài (bước 7, 10–13): Vũ Thành Nguyên

- Dịch vụ Python: `apps/writer/` (database và prompt riêng).
- Web: `apps/web/src/app/writing/`. Kiểu dữ liệu: `packages/shared/src/writing.schema.ts`.
- Phần thuộc `core` mà giai đoạn này thêm vào: đường chuyển tiếp `/writing` (`core/writer/`), `GET /catalog/posts`, tier AI `judge` và hai cờ `judged`, `forceJudge` của `/rules/check`.

## Phần dùng chung: sửa thì báo người kia

- `apps/api/src/core/`: đọc website, tra Google, gọi AI, bộ chạy rule, database, hàng đợi, cấu hình.
- `apps/api/src/app.module.ts`, `apps/api/drizzle/` (migration của core).
- `packages/shared/src/` trừ hai file `keyword.schema.ts` và `competitor.schema.ts`.
- `apps/web/src/app/_components/`, `apps/web/src/lib/`.
- `package.json` và `package-lock.json`: thêm thư viện thì làm Pull Request riêng, gộp ngay.

Sửa phần dùng chung thì làm thành Pull Request nhỏ, chỉ chứa thay đổi đó.

## Hai module không gọi code của nhau

Phần đối thủ cần từ khóa của một cụm thì gọi API:

```
GET /research/clusters/:id/handoff
```

Kết quả theo `ClusterHandoffSchema` trong `packages/shared/src/handoff.schema.ts`: `clusterId`, `name`, `intent`, `focusKeyword`, `secondaryKeywords`. Đổi kiểu này cần cả hai đồng ý.

Muốn lấy kết quả Google hay sản phẩm thì dùng `SerpService` và `CatalogService` trong `core`. Kết quả Google được lưu 30 ngày và dùng chung, nên hai người không trả tiền hai lần cho cùng một từ. Mỗi lượt tra mới tốn điểm của key Geekflare đang cấu hình trên máy.

## Quy trình git

1. `git checkout main && git pull`
2. Tạo nhánh: `feature/keyword-research` hoặc `feature/competitor-research`.
3. Làm trong thư mục của mình, commit.
4. Trước khi mở Pull Request: `git pull origin main`, rồi `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.
5. Gộp vào `main` bằng Pull Request.

## Chạy lần đầu trên máy mới

Làm theo [setup.md](setup.md). Mỗi người tự tạo `apps/api/.env` từ `.env.example`. File `.env` không đưa lên git, key xin trực tiếp và không gửi qua kênh công khai. Database tự tạo khi chạy API lần đầu, sau đó vào trang Dữ liệu bấm Đồng bộ website.
