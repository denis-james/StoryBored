"""Real API + temporary SQLite + a synthetic TMDB transport for browser tests only."""

from pathlib import Path
from tempfile import TemporaryDirectory

import httpx
import uvicorn

from backend.app import create_app
from backend.config import Settings
from tests.test_api import CONFIG, MOVIE, TV


def provider(request):
    path = request.url.path
    if path == "/3/configuration":
        return httpx.Response(200, json=CONFIG)
    if path.startswith("/3/search/"):
        query = request.url.params.get("query", "").lower()
        if query == "error":
            return httpx.Response(429)
        candidates = [{**TV, "media_type": "tv"}, {**MOVIE, "media_type": "movie"}]
        kind = path.rsplit("/", 1)[-1]
        results = [
            item
            for item in candidates
            if (kind == "multi" or item["media_type"] == kind)
            and query in (item.get("title") or item.get("name")).lower()
        ]
        return httpx.Response(200, json={"results": results})
    if path == "/3/tv/7":
        return httpx.Response(200, json=TV)
    if path == "/3/movie/7":
        return httpx.Response(200, json=MOVIE)
    if path == "/3/tv/7/season/2":
        return httpx.Response(200, json={"episodes": [{"episode_number": n} for n in [1, 3, 5]]})
    if path == "/3/tv/7/season/0":
        return httpx.Response(200, json={"episodes": [{"episode_number": 1}]})
    return httpx.Response(404)


if __name__ == "__main__":
    with TemporaryDirectory(prefix="storybored-e2e-") as temporary:
        settings = Settings(
            tmdb_token="test-only-placeholder", db_path=Path(temporary) / "e2e.sqlite3"
        )
        uvicorn.run(
            create_app(settings, httpx.MockTransport(provider)), host="127.0.0.1", port=8000
        )
