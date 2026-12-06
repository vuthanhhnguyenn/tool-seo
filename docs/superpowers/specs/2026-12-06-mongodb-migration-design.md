# Chuyển database sang MongoDB, sắp lại thư mục dữ liệu

Ngày 2026-12-06. Người yêu cầu: Vũ Thành Nguyên. Người dùng giao phần chọn cách làm cho người viết spec. Các chỗ đánh dấu **[tự quyết]** là lựa chọn của người viết, chưa được duyệt riêng.

## Vì sao

Ba lý do người dùng đưa ra:
1. Nhiều người dùng chung một database. SQLite là một file trên máy dev nên không chia sẻ được.
2. Lưu dữ liệu JSON linh hoạt hơn. Hiện mọi trường JSON (`Editable<T>`, `notes`, `attributes`...) đang là chuỗi text trong SQLite.
3. Sau này deploy lên một chỗ cố định.

## Mục tiêu

- Backend Nest (`apps/api`) dùng MongoDB thay cho SQLite/Drizzle, gồm cả phần dùng chung, module nghiên cứu từ khóa và **module nghiên cứu đối thủ (của tuanbao205)**.
- API HTTP giữ nguyên: web, writer và `@seo/shared` không phải sửa.
- Toàn bộ dữ liệu đang có trong `apps/api/data/app.db` (khoảng 2.800 dòng, 22 bảng, gồm 110 kết quả SERP đã trả tiền) được chép sang Mongo, không mất dòng nào.
- Cùng một chuỗi kết nối (`MONGODB_URI`) dùng được cho Mongo trên máy và Mongo cloud (Atlas) lúc deploy.

## Không làm

- Không đụng tới writer (`apps/writer`, Python, database riêng `apps/writer/data/writer.db`).
- Không đổi kiểu dữ liệu trong `@seo/shared`, không đổi giao diện web.
- Không deploy, không tạo Atlas thật.
- Không gộp lại dữ liệu thành tài liệu lồng nhau kiểu khác (xem Cách làm).

## Điều không được xảy ra

- Mất dữ liệu cũ, nhất là `serp_cache` (đã tốn điểm Geekflare) và các bản người dùng đã sửa (`Editable`).
- Id đổi kiểu: web, writer và URL đang dùng id số.
- Test gọi Mongo thật hoặc cần Docker đang chạy mới qua được.

## Cách làm

Ba hướng đã cân nhắc:

| Hướng | Mô tả | Được | Mất |
|---|---|---|---|
| **A. Mỗi bảng thành một collection, driver `mongodb` chính chủ** | 22 bảng thành 22 collection, trường JSON thành tài liệu con thật, id số giữ nguyên | Rủi ro thấp nhất, API không đổi, các repo giữ đúng tên hàm | Chưa tận dụng hết kiểu tài liệu lồng nhau |
| B. Gộp thành tài liệu lớn | Một lượt nghiên cứu chứa luôn keyword và cụm bên trong | Ít collection | Viết lại gần hết logic. Một lượt nhiều từ có thể chạm giới hạn 16 MB của một tài liệu |
| C. Mongoose | Như A nhưng thêm lớp schema Mongoose | Quen thuộc | Thêm một lớp kiểm tra trùng với zod đang có. Dependency nặng hơn |

**Chọn A [tự quyết].** Đây là chỗ đứng chắc nhất để sau này tối ưu từng collection khi có số đo. Zod vẫn kiểm tra dữ liệu như hiện tại.

## Thiết kế

### Chạy Mongo

- **Một cluster MongoDB Atlas dùng chung cho cả team** (người dùng chốt). Mọi backend, của bất kỳ ai, đều kết nối vào cluster này. Không dùng Mongo trong Docker và không cài Mongo trên máy.
- Atlas sẵn là replica set nên transaction dùng được.
- Người dùng tự tạo tài khoản và cluster Atlas (bản M0 miễn phí là đủ cho giai đoạn này), tạo database user cho từng người, cho phép IP của các máy chạy backend, rồi dán chuỗi kết nối vào `apps/api/.env`. Chuỗi kết nối không được commit và không được gửi vào chat.
- `.env.example` của API: bỏ `DATABASE_PATH`, thêm `MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/seo?retryWrites=true&w=majority` và `MONGODB_DB=seo`.
- Thiếu `MONGODB_URI` thì backend báo lỗi rõ ràng ngay lúc khởi động.

### Code

- `apps/api/src/core/db/`
  - `mongo.module.ts`: module toàn cục, cung cấp token `MONGO_DB` (đối tượng `Db` của driver). Đóng kết nối khi app tắt.
  - `counters.ts`: `nextId(db, name)` trả số tăng dần qua collection `counters` (`findOneAndUpdate` + `$inc`, upsert). Dùng cho các bảng hiện có id tự tăng.
  - `indexes.ts`: lúc khởi động, gom định nghĩa index của phần dùng chung và từng module, gọi `createIndexes`. Thay cho `migrate.ts` và thư mục `drizzle/`.
  - `collections.ts`: tên collection, kiểu tài liệu và index của 7 collection dùng chung.
- `modules/keyword-research/db/collections.ts` và `modules/competitor-research/db/collections.ts`: mỗi module tự giữ collection của mình, như quy tắc hai người làm hiện nay. Chủ module nào sửa file của module đó.
- **Khóa chính:** `_id` của mỗi tài liệu là khóa chính cũ: id số, id WordPress, `key` của `settings` và `serp_cache` **[tự quyết]**. Bảng tự tăng lấy id mới từ `nextId`.
- **Ngày giờ** giữ dạng chuỗi ISO như hiện tại, để kiểu trong shared không đổi **[tự quyết]**.
- **Trường JSON** lưu thành tài liệu con hoặc mảng thật. Không còn `JSON.stringify`.
- **Hàm repo và service** giữ tên và tham số, chỉ đổi thành `async`. Khoảng 100 chỗ gọi `.all()`, `.get()`, `.run()` sẽ thành `await`. Nơi gọi tới cũng phải `await` theo.
- **Transaction:** 5 chỗ `db.transaction` (1 ở catalog, 4 ở competitor) chuyển sang `session.withTransaction`.
- **Gỡ bỏ:** `drizzle-orm`, `drizzle-kit`, 3 file `drizzle*.config.ts`, thư mục `apps/api/drizzle/`, `migrate.ts`, `schema.ts`. `better-sqlite3` chuyển sang devDependency, chỉ để script chép dữ liệu dùng. Sẽ gỡ hẳn ở một thay đổi sau, khi người dùng xác nhận dữ liệu đã đủ.

### Dependency mới **[tự quyết]**

- `mongodb`, driver chính chủ.
- `mongodb-memory-server` (devDependency) cho test: chạy Mongo trong bộ nhớ, dùng `MongoMemoryReplSet` để test được transaction. Lần chạy đầu nó tải binary `mongod` (khoảng 100 MB) vào cache.

### Chép dữ liệu cũ

- Script `apps/api/scripts/sqlite-to-mongo.ts` (`npm run db:import-sqlite -w @seo/api`):
  - Đọc `app.db` ở chế độ chỉ đọc. Parse các cột JSON. Đổi `0/1` thành `boolean` ở các cột boolean.
  - Ghi vào Mongo với `_id` giữ nguyên, rồi đặt `counters` bằng id lớn nhất của từng bảng.
  - Chạy lại không tạo bản trùng (upsert theo `_id`). Collection đích đã có dữ liệu mà không truyền `--force` thì dừng.
  - Cuối cùng in bảng so số dòng SQLite với số tài liệu Mongo cho từng bảng. Chỉ coi là xong khi 22 dòng khớp.
- Bỏ qua các bảng `__drizzle_migrations*`.

### Thư mục dữ liệu, sau khi xong

| Hiện tại | Sau |
|---|---|
| `apps/api/data/app.db`, `-wal`, `-shm`, các bản `.bak` | Chuyển vào `backups/sqlite-2026-12-06/` ở gốc repo (git bỏ qua). Không xóa: người dùng tự xóa khi đã yên tâm |
| `apps/api/data/serp-samples/*.json` (chưa có code nào dùng) | `apps/api/test/fixtures/serp-samples/`, đưa vào git làm dữ liệu mẫu cho test |
| Dữ liệu chạy thật | Trên cluster Atlas dùng chung. Thư mục `apps/api/data/` không còn được tạo ra |
| `apps/writer/data/` | Giữ nguyên |

`.gitignore`: thêm `backups/`, bỏ dòng `apps/api/data/` khi thư mục đó không còn.

### Test

- Thay `keyword-research/testing.ts` và các chỗ tạo SQLite trong bộ nhớ bằng một helper dùng chung `core/db/testing.ts`. Helper khởi động `MongoMemoryReplSet` một lần cho mỗi file test, mỗi test dùng một database tên ngẫu nhiên.
- Test cũ phải qua hết sau khi đổi. Chỉ được sửa phần dựng dữ liệu và thêm `await`, không được sửa điều test kiểm tra.
- Test mới cho: `nextId` (tăng dần, chạy song song không trùng), script chép dữ liệu (chạy trên một file SQLite mẫu nhỏ tạo trong test: đủ số dòng, JSON và boolean đúng kiểu, chạy lại không trùng), và rollback của transaction.

### Phối hợp với tuanbao205

- Làm trên nhánh mới `feature/mongodb`, tách từ `feature/research-speed-auth`, sau khi gộp thêm commit `e9d7349` của nhánh `origin/feature/competitor-research` **[tự quyết]**.
- Module đối thủ được chuyển theo đúng cách như module nghiên cứu từ khóa. Trong lúc chuyển, tuanbao205 nên tạm dừng sửa các file `competitor*.repo.ts` và `db/schema.ts`. Người dùng báo cho bạn ấy trước khi chạy.
- `docs/lam-viec-2-nguoi.md` cập nhật phần "mỗi module có migration riêng" thành "mỗi module có `collections.ts` riêng".

### Tài liệu

- `CLAUDE.md`, mục Stack: "SQLite trên máy dev, qua Drizzle" đổi thành "MongoDB Atlas dùng chung cho cả team, driver `mongodb`".
- `docs/setup.md`: các bước tạo cluster Atlas, database user và danh sách IP, cách điền `MONGODB_URI`, cách chép dữ liệu cũ lên Atlas.

### Lưu ý vì cả team dùng chung một database

- Ai chạy thử trên máy mình cũng ghi vào dữ liệu thật của cả team. Test tự động không bị ảnh hưởng, vì test chạy trên Mongo trong bộ nhớ.
- Script chép dữ liệu chỉ được chạy một lần, bởi một người: người dùng.

## Phần để người làm tự quyết

- Tên chính xác của từng hàm helper và index nào cho từng collection: dựa theo câu truy vấn có sẵn trong các repo (lọc theo `runId`, `status`...).
- Cách viết healthcheck của replica set trong compose.

## Gợi ý chia việc (cho opencode-plan-split)

- **Critical:** script chép dữ liệu (rủi ro mất dữ liệu), và chuyển 4 transaction của competitor repo.
- **Khó:** competitor repo (874 dòng, 12 collection), keyword research repo cùng các service gọi nó, `counters`.
- **Thường:** catalog, health, ai-call, search cache.
- **Nhẹ:** env, xóa drizzle, tài liệu, chuyển thư mục.
- Toàn bộ code và test làm được trước khi có Atlas. Chỉ bước cuối (chép dữ liệu, chạy backend thật) cần chuỗi kết nối Atlas.
