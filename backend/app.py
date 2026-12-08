from contextlib import asynccontextmanager
from typing import Annotated, Literal

from fastapi import FastAPI, Path, Query
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

from .config import ROOT, Settings
from .database import Database
from .models import MediaType, SaveSelection
from .tmdb import TMDB, api_error

PositiveID = Annotated[int, Path(gt=0)]


def create_app(settings: Settings | None = None, transport=None):
    settings = settings or Settings.load()
    database = Database(settings.db_path)
    catalogue = TMDB(settings.tmdb_token, transport)

    @asynccontextmanager
    async def lifespan(app):
        await run_in_threadpool(database.initialize)
        yield
        await catalogue.close()

    app = FastAPI(title="StoryBored", version="0.1.0", lifespan=lifespan)

    @app.middleware("http")
    async def local_writes_only(request, call_next):
        origin = request.headers.get("origin")
        if (
            request.method in ("POST", "PUT", "PATCH", "DELETE")
            and origin
            and origin
            not in {
                "http://localhost:5173",
                "http://127.0.0.1:5173",
                "http://localhost:8000",
                "http://127.0.0.1:8000",
            }
        ):
            return JSONResponse(
                {"detail": {"message": "This prototype accepts local writes only."}},
                status_code=403,
            )
        return await call_next(request)

    @app.get("/api/health")
    async def health():
        return {"status": "ok", "tmdb_configured": catalogue.configured}

    @app.get("/api/search")
    async def search(
        query: Annotated[str, Query(min_length=2, max_length=200)],
        media_type: Literal["all", "movie", "tv"] = "all",
    ):
        query = query.strip()
        if len(query) < 2:
            raise api_error(422, "query_too_short", "Enter at least two characters.")
        return {"results": await catalogue.search(query, media_type)}

    @app.get("/api/stories/{media_type}/{source_id}")
    async def details(media_type: MediaType, source_id: PositiveID):
        return await catalogue.details(media_type, source_id)

    @app.get("/api/stories/tv/{source_id}/seasons/{season}")
    async def episodes(source_id: PositiveID, season: Annotated[int, Path(ge=0)]):
        return {"season": season, "episodes": await catalogue.episodes(source_id, season)}

    @app.get("/api/library")
    async def library():
        return {"items": await run_in_threadpool(database.list_selections)}

    @app.post("/api/library")
    async def save(selection: SaveSelection):
        story = await catalogue.details(selection.media_type, selection.source_id)
        p = selection.progress
        if selection.media_type == "tv" and p.status == "in_progress":
            if p.season not in {s["season_number"] for s in story["seasons"]}:
                raise api_error(422, "invalid_season", "Choose a season listed for this show.")
            if p.last_completed_episode not in await catalogue.episodes(
                selection.source_id, p.season
            ):
                raise api_error(422, "invalid_episode", "Choose an episode listed for this season.")
        if (
            selection.media_type == "movie"
            and p.status == "in_progress"
            and story["runtime"]
            and p.minutes >= story["runtime"]
        ):
            raise api_error(
                422, "invalid_minutes", "Choose Completed if you have finished the movie."
            )
        return await run_in_threadpool(database.save, story, p)

    # API routes are registered first. Build once to serve the UI on the same port.
    dist = ROOT / "frontend" / "dist"
    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True), name="frontend")
    return app


app = create_app()
