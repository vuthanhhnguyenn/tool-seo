"""Chạy trên máy có muse2api: hỏi việc từ web, nhờ muse2api vẽ, gửi ảnh về. Chỉ dùng thư viện có sẵn của Python.

    python muse_worker.py [--luon-chay]

Đọc MUSE_WORKER_KEY và WRITER_URL từ muse-worker.env đặt cạnh file này.
"""

import json
import sys
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
LOCAL = "http://127.0.0.1:18610"
PAUSE = 4
THREADS = 2
# Cùng giờ với keep-warm: ngoài giờ này, hỏi việc liên tục sẽ làm Render hết giờ miễn phí.
OPEN_DAYS, OPEN_HOURS = range(0, 6), range(8, 19)
# Máy có thể đặt proxy hệ thống; muse2api nằm ngay trên máy nên không đi qua đó.
local = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def read_env(path: Path) -> dict[str, str]:
    if not path.is_file():
        return {}
    pairs = (line.split("=", 1) for line in path.read_text(encoding="utf-8-sig").splitlines()
             if "=" in line and not line.lstrip().startswith("#"))
    return {name.strip(): value.strip() for name, value in pairs}


def say(text: str) -> None:
    print(f"{datetime.now():%H:%M:%S}  {text}", flush=True)


def post(opener, url: str, key: str, body: dict, timeout: float) -> dict:
    request = urllib.request.Request(url, json.dumps(body).encode(), {
        "authorization": f"Bearer {key}", "content-type": "application/json", "user-agent": "muse-worker"})
    with opener.open(request, timeout=timeout) as response:
        return json.load(response)


def muse_key(folder: Path) -> str:
    key = read_env(folder / ".env").get("MUSE2API_API_KEY", "")
    file = folder / "data" / "api_key"
    return key or (file.read_text(encoding="utf-8").strip() if file.is_file() else "")


def muse_ready() -> bool:
    try:
        with local.open(f"{LOCAL}/readyz", timeout=5) as response:
            return json.load(response).get("ready") is True
    except (OSError, ValueError):
        return False


def draw(job: dict, key: str) -> dict:
    """What to send back: the picture, or why there is none."""
    body = {"prompt": job["prompt"], "size": "3:2", "response_format": "b64_json"}
    if job.get("reference"):
        body["image"] = job["reference"]
    try:
        return {"dataBase64": post(local, f"{LOCAL}/v1/images/generations", key, body, 280)["data"][0]["b64_json"]}
    except urllib.error.HTTPError as error:
        try:
            reason = json.load(error)["error"]["message"]
        except (ValueError, LookupError, TypeError):
            reason = f"muse2api trả HTTP {error.code}"
        return {"error": str(reason)[:300]}
    except (OSError, ValueError, LookupError, TypeError) as error:
        return {"error": f"muse2api không trả ảnh ({type(error).__name__})"}


def send(url: str, key: str, body: dict) -> bool:
    for _ in range(3):
        try:
            return post(urllib.request.build_opener(), url, key, body, 90).get("kept", False)
        except urllib.error.HTTPError as error:
            say(f"Web không nhận ảnh: HTTP {error.code}")
            return False
        except (OSError, ValueError):
            time.sleep(3)
    return False


def is_open(always: bool, now: datetime) -> bool:
    return always or (now.weekday() in OPEN_DAYS and now.hour in OPEN_HOURS)


def deliver(web: str, key: str, folder: Path, job: dict, slots: threading.Semaphore) -> None:
    try:
        say("Nhận một ảnh, đang nhờ Muse vẽ...")
        started = time.time()
        result = draw(job, muse_key(folder))
        kept = send(f"{web}/images/worker/{job['id']}/result", key, result)
        say(f"Lỗi: {result['error']}" if "error" in result else
            f"Đã gửi ảnh về web sau {time.time() - started:.0f} giây." if kept else "Ảnh xong nhưng web không còn chờ.")
    finally:
        slots.release()


def work(web: str, key: str, folder: Path, always: bool) -> None:
    """Asks every few seconds, also while drawing: that is how the web knows this computer is on."""
    slots, last = threading.Semaphore(THREADS), ""
    while True:
        job = None
        free = slots.acquire(blocking=False)
        if not is_open(always, datetime.now()):
            state = "Ngoài giờ (8:00-19:00, thứ 2 đến thứ 7), tạm nghỉ. Muốn chạy cả ngoài giờ thì thêm --luon-chay."
        else:
            ready = muse_ready()
            try:
                job = post(urllib.request.build_opener(), f"{web}/images/worker/claim", key,
                           {"ready": ready, "busy": not free}, 90)
                state = "Đã nối với web, đang chờ việc." if ready else "Chưa thấy muse2api sẵn sàng. Kiểm tra cửa sổ muse2api và tài khoản muse.ai."
            except urllib.error.HTTPError as error:
                state = "Web từ chối khóa trong muse-worker.env." if error.code == 401 else f"Web đang bận (HTTP {error.code}), sẽ thử lại."
            except (OSError, ValueError):
                state = "Chưa nối được với web, sẽ thử lại."
        if state != last:
            say(state)
            last = state
        if job and job.get("id"):
            threading.Thread(target=deliver, args=(web, key, folder, job, slots), daemon=True).start()
        elif free:
            slots.release()
        time.sleep(PAUSE)


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    env = read_env(HERE / "muse-worker.env")
    web, key = env.get("WRITER_URL", "").rstrip("/"), env.get("MUSE_WORKER_KEY", "")
    if not web or not key:
        sys.exit("Thiếu WRITER_URL hoặc MUSE_WORKER_KEY trong muse-worker.env")
    folder = Path(env.get("MUSE2API_DIR") or HERE)
    try:
        work(web, key, folder, "--luon-chay" in sys.argv)
    except KeyboardInterrupt:
        say("Đã dừng.")


if __name__ == "__main__":
    main()
