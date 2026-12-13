"""Chuyển data/writer.db sang MongoDB, chạy một lần: uv run python scripts/sqlite_to_mongo.py [đường_dẫn.db]."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pymongo import MongoClient

from writer.config import Settings
from writer.sqlite_import import import_sqlite


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    path = sys.argv[1] if len(sys.argv) > 1 else "data/writer.db"
    settings = Settings()
    if not settings.mongodb_uri:
        print("Thiếu MONGODB_URI trong .env của apps/writer.")
        return 1
    if not Path(path).is_file():
        print(f"Không thấy {path}.")
        return 1
    try:
        counts = import_sqlite(path, MongoClient(settings.mongodb_uri)[settings.mongodb_db])
    except ValueError as error:
        print(error)
        return 1
    print("Đã chuyển: " + ", ".join(f"{table} {count}" for table, count in counts.items()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
