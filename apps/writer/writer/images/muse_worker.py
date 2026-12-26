"""Muse on the owner's own computer: the computer asks for work, so no port of it is opened to the internet.

The Writer leaves a job in the database and waits. `scripts/muse-worker` on that computer picks it up,
has the local muse2api draw it, and sends the picture back.
"""

import time
from collections.abc import Callable
from uuid import uuid4

from pymongo import ReturnDocument

from writer.errors import ApiError
from writer.images.muse2api import _image_mime

WAIT = 270.0  # The API gives up on the Writer after 330 s; writing the request comes first.
SEEN_WITHIN = 30.0
MAX_BYTES = 12_000_000  # One database document holds at most 16 MB.
_WORKER = "worker"

CANCELLED = "Đã hủy tạo ảnh."
OFFLINE = "Máy chạy Muse đang tắt hoặc chưa mở file chay-muse.bat."


class MuseJobs:
    def __init__(self, db):
        self.jobs = db["writer_muse_jobs"]

    def status(self) -> dict:
        worker = self.jobs.find_one({"_id": _WORKER})
        if not worker or time.time() - worker["seen"] > SEEN_WITHIN:
            return {"status": "disconnected", "message": OFFLINE}
        if not worker["ready"]:
            return {"status": "not_ready",
                    "message": "Máy chạy Muse đã kết nối nhưng muse2api chưa sẵn sàng. Kiểm tra tài khoản muse.ai trong muse2api."}
        return {"status": "ready", "message": "Muse trên máy của bạn đã sẵn sàng tạo ảnh."}

    def claim(self, ready: bool, busy: bool = False) -> dict | None:
        """Oldest waiting job. Also the computer's sign of life."""
        self.jobs.replace_one({"_id": _WORKER}, {"state": _WORKER, "seen": time.time(), "ready": ready}, upsert=True)
        if not ready or busy:
            return None
        return self.jobs.find_one_and_update({"state": "waiting"}, {"$set": {"state": "running"}},
                                             sort=[("created", 1)], return_document=ReturnDocument.AFTER)

    def finish(self, job_id: str, image: bytes | None, error: str | None) -> bool:
        """False when nobody waits for this picture any more."""
        change = {"state": "done", "image": image} if image else {"state": "failed", "error": error}
        return self.jobs.update_one({"_id": job_id, "state": "running"}, {"$set": change}).matched_count == 1

    def generate(self, prompt: str, reference: bytes | None = None, mime: str = "image/png",
                 wait: float = WAIT, pause: float = 1.5,
                 cancelled: Callable[[], bool] = lambda: False) -> tuple[bytes, str]:
        status = self.status()
        if status["status"] != "ready":
            raise ApiError(503, "MUSE_OFFLINE", status["message"])
        now = time.time()
        # Left behind when the Writer restarted while waiting.
        self.jobs.delete_many({"state": {"$ne": _WORKER}, "created": {"$lt": now - 3600}})
        job_id = uuid4().hex
        self.jobs.insert_one({"_id": job_id, "state": "waiting", "created": now, "prompt": prompt,
                              "reference": reference, "mime": mime})
        try:
            while time.time() - now < wait:
                if cancelled():
                    raise ApiError(409, "IMAGE_CANCELLED", CANCELLED)
                job = self.jobs.find_one({"_id": job_id, "state": {"$in": ["done", "failed"]}})
                if job and job["state"] == "failed":
                    raise ApiError(502, "MUSE_FAILED", f"Muse không tạo được ảnh: {job['error']}")
                if job:
                    image = bytes(job["image"])
                    return image, _image_mime(image)
                time.sleep(pause)
            raise ApiError(504, "MUSE_TIMEOUT", "Muse tạo ảnh quá lâu, hãy thử lại")
        finally:
            self.jobs.delete_one({"_id": job_id})
