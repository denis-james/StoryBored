import re
from collections import OrderedDict
from time import monotonic

import httpx
from fastapi import HTTPException


def api_error(status, code, message):
    return HTTPException(status, detail={"code": code, "message": message})


class TMDB:
    """A bounded, five-minute cache; only whitelisted metadata leaves this service."""

    def __init__(self, token: str, transport=None):
        self.configured = bool(token)
        self.client = httpx.AsyncClient(
            base_url="https://api.themoviedb.org/3/",
            headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
            timeout=10.0,
            transport=transport,
        )
        self.cache = OrderedDict()

    async def close(self):
        await self.client.aclose()

    async def get(self, path, **params):
        if not self.configured:
            raise api_error(
                503,
                "tmdb_not_configured",
                "Movie search needs a TMDB token. Add TMDB_READ_ACCESS_TOKEN to the root .env and restart the backend.",
            )
        params = {"language": "en-US", **params}
        key = (path, tuple(sorted(params.items())))
        cached = self.cache.get(key)
        if cached and cached[0] > monotonic():
            self.cache.move_to_end(key)
            return cached[1]
        try:
            response = await self.client.get(path, params=params)
        except httpx.TimeoutException:
            raise api_error(
                504, "tmdb_timeout", "TMDB took too long to respond. Please try again."
            ) from None
        except httpx.RequestError:
            raise api_error(
                502, "tmdb_unavailable", "We couldn't reach TMDB. Please try again."
            ) from None
        if response.status_code in (401, 403):
            raise api_error(
                503,
                "tmdb_auth_failed",
                "TMDB rejected the server token. Check the API Read Access Token in .env and restart the backend.",
            )
        if response.status_code == 429:
            raise api_error(
                429,
                "tmdb_rate_limited",
                "TMDB is receiving too many requests. Wait a moment and try again.",
            )
        if response.status_code == 404:
            raise api_error(
                404, "story_not_found", "This title or season is no longer available on TMDB."
            )
        if not response.is_success:
            raise api_error(
                502, "tmdb_unavailable", "TMDB is unavailable right now. Please try again."
            )
        try:
            data = response.json()
            if not isinstance(data, dict):
                raise TypeError()
        except ValueError, TypeError:
            raise api_error(
                502,
                "tmdb_invalid_response",
                "TMDB returned an unreadable response. Please try again.",
            ) from None
        self.cache[key] = (monotonic() + 300, data)
        self.cache.move_to_end(key)
        while len(self.cache) > 128:
            self.cache.popitem(last=False)
        return data

    async def image_base(self):
        config = await self.get("configuration")
        images = config.get("images", {})
        base = images.get("secure_base_url", "")
        sizes = images.get("poster_sizes", [])
        # Only produce trusted HTTPS image URLs. No arbitrary remote URLs from metadata.
        if base != "https://image.tmdb.org/t/p/":
            return None
        size = next((s for s in ("w342", "w500", "w185", "original") if s in sizes), None)
        return f"{base}{size}" if size else None

    @staticmethod
    def normalize(data, media_type, image_base):
        date = data.get("release_date" if media_type == "movie" else "first_air_date") or ""
        path = data.get("poster_path") or ""
        return {
            "story_id": f"tmdb:{media_type}:{data['id']}",
            "provider": "tmdb",
            "source_id": data["id"],
            "media_type": media_type,
            "title": data.get("title" if media_type == "movie" else "name") or "Untitled",
            "release_year": date[:4] if re.match(r"^\d{4}-", date) else None,
            "poster_url": f"{image_base}{path}"
            if image_base and re.fullmatch(r"/[A-Za-z0-9_.-]+", path)
            else None,
        }

    async def search(self, query, media_type):
        data = await self.get(
            f"search/{'multi' if media_type == 'all' else media_type}",
            query=query,
            include_adult="false",
            page=1,
        )
        base = await self.image_base()
        results = []
        seen = set()
        for item in data.get("results", []):
            kind = item.get("media_type") if media_type == "all" else media_type
            if (
                kind not in ("movie", "tv")
                or not isinstance(item.get("id"), int)
                or item.get("adult")
            ):
                continue
            story = self.normalize(item, kind, base)
            if story["story_id"] not in seen:
                results.append(story)
                seen.add(story["story_id"])
        return results[:20]

    async def details(self, media_type, source_id):
        data = await self.get(f"{media_type}/{source_id}")
        if data.get("id") != source_id:
            raise api_error(502, "tmdb_invalid_response", "TMDB returned an unexpected title.")
        story = self.normalize(data, media_type, await self.image_base())
        story["runtime"] = (data.get("runtime") or None) if media_type == "movie" else None
        story["seasons"] = (
            [
                {"season_number": s["season_number"], "episode_count": s.get("episode_count", 0)}
                for s in data.get("seasons", [])
                if isinstance(s.get("season_number"), int)
            ]
            if media_type == "tv"
            else []
        )
        return story

    async def episodes(self, source_id, season):
        data = await self.get(f"tv/{source_id}/season/{season}")
        return sorted(
            {
                episode["episode_number"]
                for episode in data.get("episodes", [])
                if isinstance(episode.get("episode_number"), int) and episode["episode_number"] > 0
            }
        )
