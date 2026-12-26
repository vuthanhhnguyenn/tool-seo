# Nối muse2api trên máy cá nhân với web

Máy tự hỏi việc từ Writer nên không cần mở cổng hay đường hầm.

1. Đặt `MUSE_WORKER_KEY` (chuỗi ngẫu nhiên), `TEXT_IMAGE_PROVIDER=muse_worker`, `IMAGE_PROVIDER=muse_worker` ở Writer.
2. Chép `muse_worker.py`, `chay-muse.bat` và `muse-worker.env` vào thư mục muse2api. `muse-worker.env` có hai dòng:
   ```env
   WRITER_URL=https://tool-seo-writer.onrender.com
   MUSE_WORKER_KEY=<cùng giá trị với Writer>
   ```
3. Bấm đúp `chay-muse.bat`, giữ cửa sổ mở. Trạng thái xem ở trang Thư viện ảnh AI.

Mặc định chỉ hỏi việc 8:00 đến 19:00, thứ 2 đến thứ 7, cùng giờ với `scripts/keep-warm`, vì hỏi việc làm Writer thức và tốn giờ miễn phí của Render. Chạy `chay-muse.bat --luon-chay` để bỏ giới hạn này.
