import httpx
import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.config import Settings

# Deliberately synthetic metadata; no network or real API credentials are used.
MOVIE = {
    "id": 7,
    "title": "Example Movie",
    "release_date": "2020-01-01",
    "poster_path": "/example.jpg",
    "runtime": 120,
    "overview": "SPOILER",
}
TV = {
    "id": 7,
    "name": "Dark",
    "first_air_date": "2017-12-01",
    "poster_path": None,
    "seasons": [{"season_number": 0, "episode_count": 1}, {"season_number": 2, "episode_count": 3}],
    "overview": "SPOILER",
}
CONFIG = {"images": {"secure_base_url": "https://image.tmdb.org/t/p/", "poster_sizes": ["w342"]}}


def provider(request):
    assert request.headers["Authorization"] == "Bearer test-only-placeholder"
    path = request.url.path
    if path == "/3/configuration":
        return httpx.Response(200, json=CONFIG)
    if path.startswith("/3/search/"):
        assert request.url.params["include_adult"] == "false"
        assert request.url.params["query"] == "Dar"
        kind = path.rsplit("/", 1)[-1]
        results = {
            "movie": [MOVIE],
            "tv": [TV],
            "multi": [
                {**TV, "media_type": "tv"},
                {"id": 3, "media_type": "person"},
                {**MOVIE, "media_type": "movie"},
                {**MOVIE, "media_type": "movie"},
            ],
        }[kind]
        return httpx.Response(200, json={"results": results})
    if path == "/3/movie/7":
        return httpx.Response(200, json=MOVIE)
    if path == "/3/tv/7":
        return httpx.Response(200, json=TV)
    if path == "/3/tv/7/season/2":
        # Gaps catch implementations that fabricate episode options from a count.
        return httpx.Response(
            200,
            json={
                "episodes": [
                    {"episode_number": n, "name": "SPOILER", "overview": "SPOILER"}
                    for n in [1, 3, 5]
                ]
            },
        )
    if path == "/3/tv/7/season/0":
        return httpx.Response(200, json={"episodes": [{"episode_number": 1}]})
    return httpx.Response(404, json={"status_message": "Not found"})


@pytest.fixture
def settings(tmp_path):
    return Settings(tmdb_token="test-only-placeholder", db_path=tmp_path / "test.sqlite3")


@pytest.fixture
def client(settings):
    with TestClient(create_app(settings, httpx.MockTransport(provider))) as client:
        yield client


def selection(kind="tv", **progress):
    return {
        "media_type": kind,
        "source_id": 7,
        "progress": progress or {"status": "in_progress", "season": 2, "last_completed_episode": 3},
    }


def test_missing_token_does_not_break_health_or_library(tmp_path):
    with TestClient(create_app(Settings(db_path=tmp_path / "empty.sqlite3"))) as client:
        assert client.get("/api/health").json() == {"status": "ok", "tmdb_configured": False}
        assert client.get("/api/library").json() == {"items": []}
        response = client.get("/api/search?query=Dark")
        assert response.status_code == 503
        assert response.json()["detail"]["code"] == "tmdb_not_configured"


@pytest.mark.parametrize(
    "kind,expected",
    [("all", ["tmdb:tv:7", "tmdb:movie:7"]), ("movie", ["tmdb:movie:7"]), ("tv", ["tmdb:tv:7"])],
)
def test_search_filters_identifiers_and_spoiler_whitelist(client, kind, expected):
    response = client.get("/api/search", params={"query": " Dar ", "media_type": kind})
    assert response.status_code == 200
    assert [s["story_id"] for s in response.json()["results"]] == expected
    assert "SPOILER" not in response.text
    assert "test-only-placeholder" not in response.text
    if kind == "movie":
        assert (
            response.json()["results"][0]["poster_url"]
            == "https://image.tmdb.org/t/p/w342/example.jpg"
        )


def test_details_and_episode_numbers_omit_spoilers(client):
    response = client.get("/api/stories/tv/7")
    assert response.json()["seasons"][1]["season_number"] == 2
    assert "SPOILER" not in response.text
    response = client.get("/api/stories/tv/7/seasons/2")
    assert response.json()["episodes"] == [1, 3, 5]
    assert "SPOILER" not in response.text


def test_tv_save_upsert_provider_collision_and_restart(client, settings):
    assert client.post("/api/library", json=selection()).status_code == 200
    assert (
        client.post(
            "/api/library", json=selection(status="in_progress", season=2, last_completed_episode=5)
        ).status_code
        == 200
    )
    assert (
        client.post("/api/library", json=selection("movie", status="completed")).status_code == 200
    )
    with TestClient(create_app(settings, httpx.MockTransport(provider))) as restarted:
        items = restarted.get("/api/library").json()["items"]
        assert len(items) == 2
        assert {s["story_id"] for s in items} == {"tmdb:tv:7", "tmdb:movie:7"}
        tv = next(s for s in items if s["media_type"] == "tv")
        assert tv["progress"]["last_completed_episode"] == 5
        assert tv["title"] == "Dark"


@pytest.mark.parametrize(
    "progress",
    [
        {"status": "in_progress", "season": 2, "last_completed_episode": 2},
        {"status": "in_progress", "season": 99, "last_completed_episode": 1},
        {"status": "in_progress", "season": 2},
        {"status": "in_progress", "season": -1, "last_completed_episode": 1},
        {"status": "in_progress", "season": 2, "last_completed_episode": 0},
        {"status": "not_started", "season": 2},
        {"status": "completed"},
        {"status": "in_progress", "minutes": 12},
    ],
)
def test_invalid_tv_progress_is_never_written(client, progress):
    assert client.post("/api/library", json=selection(**progress)).status_code == 422
    assert client.get("/api/library").json()["items"] == []


@pytest.mark.parametrize(
    "progress,expected",
    [
        ({"status": "not_started"}, 200),
        ({"status": "completed"}, 200),
        ({"status": "in_progress", "minutes": 45}, 200),
        ({"status": "in_progress", "minutes": 120}, 422),
        ({"status": "in_progress", "minutes": 0}, 422),
        ({"status": "in_progress", "minutes": 2.5}, 422),
        ({"status": "completed", "minutes": 120}, 422),
        ({"status": "in_progress", "season": 1, "last_completed_episode": 1}, 422),
    ],
)
def test_movie_progress(client, progress, expected):
    assert client.post("/api/library", json=selection("movie", **progress)).status_code == expected


def test_specials_and_reset(client):
    assert (
        client.post(
            "/api/library", json=selection(status="in_progress", season=0, last_completed_episode=1)
        ).status_code
        == 200
    )
    reset = client.post("/api/library", json=selection(status="not_started"))
    assert reset.json()["progress"] == {
        "status": "not_started",
        "season": None,
        "last_completed_episode": None,
        "minutes": None,
    }


@pytest.mark.parametrize(
    "upstream,expected,code",
    [
        (401, 503, "tmdb_auth_failed"),
        (403, 503, "tmdb_auth_failed"),
        (429, 429, "tmdb_rate_limited"),
        (500, 502, "tmdb_unavailable"),
        (404, 404, "story_not_found"),
    ],
)
def test_clean_upstream_errors(settings, upstream, expected, code):
    transport = httpx.MockTransport(
        lambda req: httpx.Response(upstream, json={"secret": "never echo this"})
    )
    with TestClient(create_app(settings, transport)) as client:
        response = client.get("/api/search?query=Dar")
        assert response.status_code == expected
        assert response.json()["detail"]["code"] == code
        assert "never echo" not in response.text


@pytest.mark.parametrize("error,expected", [(httpx.ReadTimeout, 504), (httpx.ConnectError, 502)])
def test_network_failures(settings, error, expected):
    def fail(request):
        raise error("sensitive upstream details", request=request)

    with TestClient(create_app(settings, httpx.MockTransport(fail))) as client:
        response = client.get("/api/search?query=Dar")
        assert response.status_code == expected
        assert "sensitive" not in response.text


def test_cache_and_invalid_json(settings):
    calls = []

    def counted(request):
        calls.append(request.url.path)
        return provider(request)

    with TestClient(create_app(settings, httpx.MockTransport(counted))) as client:
        for _ in range(2):
            assert client.get("/api/search?query=Dar").status_code == 200
    assert calls == ["/3/search/multi", "/3/configuration"]
    with TestClient(
        create_app(settings, httpx.MockTransport(lambda req: httpx.Response(200, text="bad json")))
    ) as client:
        assert client.get("/api/search?query=Dar").status_code == 502


@pytest.mark.parametrize(
    "url",
    [
        "/api/search?query=x",
        "/api/search?query=%20%20",
        "/api/search?query=Dar&media_type=book",
        "/api/stories/person/7",
        "/api/stories/tv/-1",
    ],
)
def test_input_validation(client, url):
    assert client.get(url).status_code == 422


def test_client_cannot_supply_metadata_or_cross_origin_write(client):
    assert client.post("/api/library", json={**selection(), "title": "Forged"}).status_code == 422
    assert (
        client.post(
            "/api/library", json=selection(), headers={"Origin": "https://example.com"}
        ).status_code
        == 403
    )


def test_settings_resolve_from_root_and_env_overrides(monkeypatch, tmp_path):
    from backend import config

    monkeypatch.setattr(config, "ROOT", tmp_path)
    (tmp_path / ".env").write_text(
        "TMDB_READ_ACCESS_TOKEN=file-token\nSTORYBORED_DB_PATH=data/custom.sqlite3\n"
    )
    monkeypatch.setenv("TMDB_READ_ACCESS_TOKEN", "env-token")
    monkeypatch.delenv("STORYBORED_DB_PATH", raising=False)
    settings = Settings.load()
    assert settings.tmdb_token == "env-token"
    assert settings.db_path == tmp_path / "data" / "custom.sqlite3"
    assert "env-token" not in repr(settings)
