"""Isolated missing-token app for the browser check. Does not read the user's .env."""

from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn

from backend.app import create_app
from backend.config import Settings

if __name__ == "__main__":
    with TemporaryDirectory(prefix="storybored-no-token-") as temporary:
        uvicorn.run(
            create_app(Settings(db_path=Path(temporary) / "empty.sqlite3")),
            host="127.0.0.1",
            port=8001,
        )
