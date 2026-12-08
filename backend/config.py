import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]


@dataclass(frozen=True)
class Settings:
    tmdb_token: str = field(default="", repr=False)
    db_path: Path = ROOT / "data" / "storybored.sqlite3"

    @classmethod
    def load(cls):
        values = {**dotenv_values(ROOT / ".env"), **os.environ}
        path = Path(values.get("STORYBORED_DB_PATH") or "data/storybored.sqlite3")
        return cls(
            tmdb_token=(values.get("TMDB_READ_ACCESS_TOKEN") or "").strip(),
            db_path=path if path.is_absolute() else ROOT / path,
        )
