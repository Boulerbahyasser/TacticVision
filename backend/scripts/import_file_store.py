"""Import videos saved by the old file-only storage (record.json / overrides.json) into the database.

Usage (from backend/):
    python scripts/import_file_store.py you@example.com

The user must already exist (register in the app first). Videos already in the database are
skipped, so the script can be run more than once. Files on disk are left where they are.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import get_settings  # noqa: E402
from app.db import Database  # noqa: E402
from app.models.video import VideoRecord  # noqa: E402
from app.services.auth import AuthService, resolve_secret  # noqa: E402
from app.services.storage import NotFound, VideoStore  # noqa: E402


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    settings = get_settings()
    db = Database(settings.db_url)
    db.create_all()
    store = VideoStore(settings.videos_dir, db)
    user = AuthService(db, resolve_secret(settings.secret_key, settings.data_dir), settings.token_ttl_minutes).get_by_email(sys.argv[1])
    if user is None:
        print(f"No user with email {sys.argv[1]!r}. Register in the app first.")
        return 1

    imported = skipped = 0
    for folder in sorted(settings.videos_dir.iterdir()):
        record_file = folder / "record.json"
        if not record_file.is_file():
            continue
        rec = VideoRecord.model_validate_json(record_file.read_text(encoding="utf-8"))
        try:
            store.get(rec.id)
            skipped += 1
            continue
        except NotFound:
            pass
        if rec.job.status in ("queued", "processing"):  # an interrupted job cannot resume
            rec.job.status = "failed"
            rec.job.error = "Processing was interrupted. Start it again."
        rec.has_tactical_data = (folder / "tactical.json").is_file()
        store.create(rec, owner_id=user.id)
        overrides_file = folder / "overrides.json"
        if overrides_file.is_file():
            for track_id, team in json.loads(overrides_file.read_text(encoding="utf-8")).items():
                store.set_override(rec.id, int(track_id), team)
        imported += 1
        print(f"imported {rec.id}  {rec.title!r}")

    print(f"done: {imported} imported, {skipped} already in the database")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
