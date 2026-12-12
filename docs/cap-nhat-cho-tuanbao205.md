# Cập nhật mới: MongoDB Atlas và các tính năng khác

Gửi tuanbao205. PR gộp: https://github.com/vuthanhhnguyenn/tool-seo/pull/1 (nhánh `feature/mongodb-atlas` vào `main`).

Phần quan trọng nhất với bạn là **database đã chuyển từ SQLite sang MongoDB Atlas, và module nghiên cứu đối thủ của bạn đã được chuyển theo**. Cả 12 bảng của bạn đã được chuyển, giữ nguyên tên hàm, kiểu dữ liệu và API HTTP. Bạn đọc mục 1 và 2 trước, các mục sau chỉ cần lướt.

## 1. Việc bạn cần làm để chạy được

1. Lấy nhánh mới: `git fetch` rồi `git switch feature/mongodb-atlas` (hoặc gộp nó vào nhánh của bạn).
2. Chạy `npm install` rồi `npm run build:shared`.
3. Xin mình **chuỗi kết nối Atlas** qua kênh riêng (không gửi vào nhóm chung). Dán vào `apps/api/.env`:
   ```
   MONGODB_URI=<chuỗi mình gửi>
   MONGODB_DB=seo
   ```
   Thiếu `MONGODB_URI` thì backend báo lỗi rõ ngay lúc khởi động.
4. Bảo mình thêm **IP máy bạn** vào danh sách cho phép của Atlas (Network Access). Chưa có thì kết nối sẽ bị từ chối.
5. Bỏ `DATABASE_PATH` khỏi `.env` của bạn. Biến này không còn dùng.
6. Cần **Redis** như trước: `docker compose up -d redis`.

Cả team dùng chung **một database**. Ai chạy thử trên máy mình cũng ghi vào dữ liệu thật của mọi người. Test tự động thì không sao, vì test chạy trên Mongo trong bộ nhớ.

> **Đừng chạy `npm run db:import-sqlite` với file SQLite cũ trên máy bạn.** Mình đã chép dữ liệu từ máy mình lên Atlas. File SQLite của bạn có id trùng với dữ liệu đó (ví dụ cả hai đều có run số 1), nên chạy với `--force` sẽ ghi đè. Nếu bạn có dữ liệu quan trọng trong SQLite của mình, nhắn mình để cùng xử lý.

## 2. MongoDB: cái gì thay đổi

### Cấu trúc
- Mỗi bảng cũ thành một collection **cùng tên** (ví dụ `competitor_runs`, `competitor_pages`...). Có thêm collection `counters` để cấp id.
- **Id vẫn là số**, nằm ở trường `_id`. Web, writer và URL không đổi. Repo vẫn trả về `id`: dùng `fromDoc` và `toDoc` trong `core/db/ids.ts` để đổi qua lại.
- Id mới lấy bằng `nextId(db, 'tên_collection')` trong `core/db/counters.ts`. Không tự đặt `_id`.
- Các cột JSON giờ là **tài liệu con thật**, không còn là chuỗi text. `Editable<T>` đọc ra là object.
- Ngày giờ vẫn là chuỗi ISO, như trước.

### Code của bạn
- **Tất cả hàm trong `competitor.repo.ts` giờ trả về `Promise`.** Nơi gọi phải `await`. Tên hàm và tham số giữ nguyên.
- Repo nhận `MONGO` (đối tượng `Db`) và `MONGO_CLIENT` qua `@Inject`, thay cho `DB` cũ.
- `db/schema.ts` thay bằng **`modules/competitor-research/db/collections.ts`**: tên collection (`COMPETITOR`), kiểu tài liệu và danh sách index (`COMPETITOR_INDEXES`). File này vẫn là của bạn.
- **4 transaction** cũ (`db.transaction`) giờ đi qua một hàm bọc `this.transaction(...)` dùng `session.withTransaction`. Mình có thêm 4 test kiểm tra rollback: lỗi giữa chừng thì không còn tài liệu nào sót lại.
- Index tự tạo lúc khởi động. **Không còn migration**: thư mục `apps/api/drizzle/` và các lệnh `db:generate:*` đã bị xóa.

### Muốn thêm trường, collection hoặc index
- Thêm trường: sửa kiểu trong `collections.ts` và code. Không cần migration. Tài liệu cũ sẽ thiếu trường đó, nên code đọc phải chịu được `undefined`.
- Thêm index: thêm một dòng vào `COMPETITOR_INDEXES`. Tự tạo lúc khởi động.
- Thêm collection: thêm tên vào `COMPETITOR` và kiểu tài liệu tương ứng.

### Viết test
- Dùng `testMongo()` trong `core/db/testing.ts`. Nó trả `{ db, client, close() }`, mỗi lần gọi ra một database riêng. Trước đây bạn dùng `memoryDb()`.
- Lần đầu chạy test, thư viện tải `mongod` khoảng 65 MB, nên lần đó chậm.
- Chạy test API: `npm test -w @seo/api`. Nếu thấy lỗi ngẫu nhiên kiểu `ECONNREFUSED` tới Mongo thì chạy tuần tự: `npx jest -i` (trong `apps/api`). Mình chưa tìm ra nguyên nhân chính xác khi chạy song song.

## 3. Những thứ mới khác trong PR (không liên quan tới Mongo)

PR này gộp luôn các thứ chưa vào `main`:

- **Nghiên cứu từ khóa:**
  - Gợi ý từ Google và DuckDuckGo.
  - Google Ads cho lượt tìm và từ gợi ý, xuất CSV.
  - Nhóm bằng AI trước khi tra Google.
  - Giao diện khu làm việc có thanh bên cụm, lọc và sắp xếp.
- **Chế độ "Phát triển sản phẩm mới":** tick ở màn hình nghiên cứu thì không bỏ từ khóa của sản phẩm chưa có trong catalog.
- **Chạy nhanh hơn:** AI đề xuất từ chạy song song với gợi ý và Google Ads; lọc bắt đầu sớm; thanh % chạy lại ở mỗi giai đoạn. Mỗi bước ghi thời gian vào ghi chú của lượt chạy.
- **Đăng nhập JWT**, có chừa chỗ cho SSO. Mặc định **tắt** (`AUTH_ENABLED`), nên không ảnh hưởng gì nếu bạn không bật.
- **Giai đoạn C, viết bài:** dịch vụ Python `apps/writer` và trang Viết bài trên web. Cần thêm `npm run writer` và `apps/writer/.env` nếu bạn muốn chạy phần này. Hướng dẫn trong `docs/setup.md`.

## 4. Cần để ý

- Module của bạn **không import code của module từ khóa**, như quy ước cũ. Hai module vẫn trao đổi qua `ClusterHandoffSchema`.
- Trước khi sửa `competitor.repo.ts` hoặc `collections.ts` trong lúc PR chưa merge, nhắn mình để tránh xung đột: hai file này mình đã viết lại nhiều.
- Hướng dẫn đầy đủ ở `docs/setup.md` (mục MongoDB Atlas) và `docs/lam-viec-2-nguoi.md`.
