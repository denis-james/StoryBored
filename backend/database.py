import sqlite3
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path

from .models import Progress


class Database:
    def __init__(self, path: Path):
        self.path = path

    def connect(self):
        connection = sqlite3.connect(self.path, timeout=5)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        return connection

    def initialize(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with closing(self.connect()) as db, db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS stories (
                    story_id TEXT PRIMARY KEY,
                    provider TEXT NOT NULL,
                    source_id INTEGER NOT NULL,
                    media_type TEXT NOT NULL CHECK(media_type IN ('movie', 'tv')),
                    title TEXT NOT NULL,
                    release_year TEXT,
                    poster_url TEXT,
                    runtime INTEGER,
                    UNIQUE(provider, media_type, source_id)
                );
                CREATE TABLE IF NOT EXISTS progress (
                    story_id TEXT PRIMARY KEY REFERENCES stories(story_id),
                    status TEXT NOT NULL,
                    season INTEGER,
                    last_completed_episode INTEGER,
                    minutes INTEGER,
                    updated_at TEXT NOT NULL
                );
            """)

    @staticmethod
    def serialize(row):
        result = dict(row)
        result["progress"] = {
            key: result.pop(key)
            for key in ("status", "season", "last_completed_episode", "minutes")
        }
        return result

    def list_selections(self):
        with closing(self.connect()) as db:
            return [
                self.serialize(row)
                for row in db.execute(
                    "SELECT * FROM stories JOIN progress USING(story_id) "
                    "ORDER BY updated_at DESC, story_id"
                )
            ]

    def save(self, story: dict, progress: Progress):
        story_fields = (
            "story_id",
            "provider",
            "source_id",
            "media_type",
            "title",
            "release_year",
            "poster_url",
            "runtime",
        )
        updated_at = datetime.now(UTC).isoformat()
        with closing(self.connect()) as db, db:
            db.execute(
                """
                INSERT INTO stories VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(story_id) DO UPDATE SET
                    title=excluded.title, release_year=excluded.release_year,
                    poster_url=excluded.poster_url, runtime=excluded.runtime
                """,
                [story.get(key) for key in story_fields],
            )
            db.execute(
                """
                INSERT INTO progress VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(story_id) DO UPDATE SET
                    status=excluded.status, season=excluded.season,
                    last_completed_episode=excluded.last_completed_episode,
                    minutes=excluded.minutes, updated_at=excluded.updated_at
                """,
                [
                    story["story_id"],
                    progress.status,
                    progress.season,
                    progress.last_completed_episode,
                    progress.minutes,
                    updated_at,
                ],
            )
            row = db.execute(
                "SELECT * FROM stories JOIN progress USING(story_id) WHERE story_id = ?",
                (story["story_id"],),
            ).fetchone()
            return self.serialize(row)
