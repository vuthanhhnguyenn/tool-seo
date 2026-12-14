# P2 · Dữ liệu chung — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hai giọng dùng cùng dàn ý và chứng cứ.

**Architecture:** Sau P1 và P9.1. Writer tạo một snapshot bất biến cho mỗi chủ đề.

**Tech Stack:** Next.js, TypeScript, Vitest, NestJS, Jest, BullMQ, FastAPI, SQLite, pytest theo phần liên quan.

**Spec:** [Thiết kế đã duyệt](../specs/2026-12-13-automated-editorial-review-design.md) · [Điều phối](2026-12-13-00-dieu-phoi.md)

## Global Constraints

- Làm đúng một task theo thứ tự điều phối. Giữ thay đổi có sẵn, kiểm tra git status trước khi sửa. Không tự thêm thư viện, đổi kho dữ liệu hay dùng API mất phí.
- Giữ đường bài đơn, bản AI gốc và lịch sử sửa tay. Không tự duyệt, không ghi WordPress. Dùng nguồn Hupuna được phép cho giá và cam kết.
- Chạy lệnh từ gốc repo trong PowerShell. Đường dẫn dưới đây tính theo các thư mục viết tắt trong điều phối. Chỉ tạo file liệt kê nếu chưa có.

## Review Focus

- P2.1 — Đảo khóa JSON cho cùng mã.
- P2.1 — Đảo thứ tự mục đổi mã.
- P2.1 — Đổi nguồn sau chụp không đổi bản B.
- P2.2 — ID chứng cứ lạ bị từ chối.
- P2.2 — URL lỗi không đổi kiểu bài.

---

### P2.1 · Đóng băng đầu vào

**Files:** W/brief.py, W/research_service.py, W/models.py, W/store.py, S/writing.schema.ts, T/test_snapshot.py

**Interfaces:** snapshot_hash(payload:dict) → str. Snapshot có snapshotId, outlineVersionId, sections[{sectionId,mustCover,evidenceIds,targets}], evidence, digest và các trường P2.

- [ ] Viết ca P2.1 trong file test nêu trên. Đảo khóa JSON cho cùng mã. Đảo thứ tự mục đổi mã. Đổi nguồn sau chụp không đổi bản B.

```python
assert snapshot_hash({"a":1,"b":2}) == snapshot_hash({"b":2,"a":1})
assert snapshot_hash({"a":[1,2]}) != snapshot_hash({"a":[2,1]})
```

- [ ] Chạy `apps/writer/.venv/Scripts/python.exe -m pytest apps/writer/tests/test_snapshot.py -q`. Xác nhận ca mới đỏ đúng hành vi thiếu. Nếu đã xanh, giữ làm hồi quy và chỉ xử lý phần còn thiếu.
- [ ] Lưu JSON UTF-8 sort_keys, separators gọn, SHA-256 trước khi thêm digest và snapshotId. Loại giọng, thời gian, ID bản riêng. Lưu cả nội dung, nguồn, phiên bản, mục tiêu đọc, tiêu đề, SEO, FAQ, giới hạn, kết luận. Dùng lại bản đọc URL đã xác minh.
- [ ] Chạy lại cùng lệnh. Tất cả ca phải xanh. Ghi kết quả thực tế và bước chưa thử.
- [ ] Kiểm diff theo file và bàn giao riêng `P2.1 Đóng băng đầu vào` theo mục Kết thúc trong điều phối.

### P2.2 · Kiểm dàn ý

**Files:** W/outline_service.py, W/brief.py, T/test_snapshot.py

**Interfaces:** prepare_topic(topic:dict) → dict {status,snapshotId,reasons}. status ready hoặc needs_review.

- [ ] Viết ca P2.2 trong file test nêu trên. ID chứng cứ lạ bị từ chối. URL lỗi không đổi kiểu bài.

```python
assert result["status"] == "needs_review"
assert result["snapshotId"] is None
```

- [ ] Chạy `apps/writer/.venv/Scripts/python.exe -m pytest apps/writer/tests/test_snapshot.py -q`. Xác nhận ca mới đỏ đúng hành vi thiếu. Nếu đã xanh, giữ làm hồi quy và chỉ xử lý phần còn thiếu.
- [ ] Từ khóa mới hoặc đọc phiên bản đã chỉ định, giữ nguồn gốc và tiêu đề đã chọn. Thiếu lựa chọn lấy tiêu đề hợp lệ đầu tiên. Kiểm dàn ý qua Nest, sửa an toàn tối đa một lần. H/B còn lại, thiếu ý, rỗng, lỗi check hay xung đột thì cách ly chủ đề. Không đánh dấu người dùng duyệt.
- [ ] Thử nguồn đổi sinh nhóm mới, bài gốc giữ nguyên. Không dùng đối thủ cho lời hứa Hupuna.
- [ ] Chạy lại cùng lệnh. Tất cả ca phải xanh. Ghi kết quả thực tế và bước chưa thử.
- [ ] Kiểm diff theo file và bàn giao riêng `P2.2 Kiểm dàn ý` theo mục Kết thúc trong điều phối.
