# StoryBored

A local story-selection prototype: search for a movie or TV series, choose the right title, and save your viewing progress. React provides the interface, FastAPI talks to TMDB, and SQLite stores your personal shelf.

## Quick start on Windows

Prerequisites: Python 3.14+ (the existing project requirement), [uv](https://docs.astral.sh/uv/getting-started/installation/), and Node.js 22.12+ with npm (Node 24 LTS is suitable). Run these commands in PowerShell.

```powershell
Set-Location D:\StoryBored
uv sync --locked

# Only create .env if you don't already have one.
if (!(Test-Path -LiteralPath .env)) { Copy-Item -LiteralPath .env.example -Destination .env }
notepad .env
```

In `.env`, set `TMDB_READ_ACCESS_TOKEN` to your **API Read Access Token** from [TMDB API settings](https://www.themoviedb.org/settings/api). This is the bearer token, not the shorter API key. Leave it blank to inspect the setup screen without live search. Do not put this token in the frontend, prefix it with `VITE_`, or commit it.

Build the frontend once and serve the entire app:

```powershell
Set-Location D:\StoryBored\frontend
npm ci
npm run build
Set-Location D:\StoryBored
uv run uvicorn backend.app:app --host 127.0.0.1 --port 8000
```

Open **http://127.0.0.1:8000**. Stop the server with Ctrl+C. Rebuild the frontend and restart the backend after changing the built UI. Restart after changing `.env` as well. The compiled frontend is generated locally and is not committed.

### Development with live reload

Terminal 1, from the project root:

```powershell
uv run uvicorn backend.app:app --reload --host 127.0.0.1 --port 8000
```

Terminal 2:

```powershell
Set-Location D:\StoryBored\frontend
npm run dev
```

Open **http://127.0.0.1:5173**. Vite forwards `/api` to FastAPI on port 8000. Keep these ports for the prototype; write requests allow only the documented local origins. No permissive cross-origin access is required.

If npm is unavailable, install Node.js with npm and reopen PowerShell. This machine initially had only the bundled Codex Node executable; verification used a temporary npm CLI under ignored `.tools/package/bin/npm-cli.js`. While that file remains available, `node ..\.tools\package\bin\npm-cli.js run build` from `frontend` is equivalent to `npm run build`.

## Try it

1. Type `Dar`, then choose the TV series **Dark** from the returned TMDB matches.
2. Choose **I have completed episodes**, **Season 2**, and **Episode 3**.
3. Select **Save my place**. Refresh the page and open Dark from your shelf to resume editing.
4. For a movie, save **Not started yet**, **Currently watching** with an integer minute position, or **Completed**.

The `Dar → Dark` sequence is tested with synthetic TMDB responses. Real partial-title retrieval, ranking, and catalogue availability depend on TMDB and still require a valid token to verify. There is no fabricated catalogue or demo-data fallback in the normal app.

## Configuration and local data

| Variable | Default | Purpose |
| --- | --- | --- |
| `TMDB_READ_ACCESS_TOKEN` | Blank | Backend-only TMDB bearer token |
| `STORYBORED_DB_PATH` | `data/storybored.sqlite3` | SQLite file; relative paths resolve from the project root |

The root `.env` is loaded independently of the shell's working directory. Environment variables take precedence. `.env`, SQLite files and their journal files are ignored by Git. The existing `.env.example` comments and Python package have been preserved.

This is one local shelf, shared by browsers using this backend. There are no accounts, identities or authentication. Bind to `127.0.0.1`; this prototype is not configured as a public multi-user service. Saved titles remain readable without a token; selecting fresh details or saving changes requires TMDB. Nothing is written to your TMDB account.

## Design decisions

- **Discovery only.** TMDB identifies stories; it does not supply a narrative knowledge base. No LLM, books, Redis, authentication, graph or summary generation is included.
- **Provider-qualified identity.** `tmdb:tv:70523` and `tmdb:movie:70523` are distinct. `stories` stores catalogue metadata and `progress` stores a separate viewing position. Saving the same story updates its existing record in one transaction.
- **Server-owned metadata.** The browser submits only provider ID, media type and progress. The API obtains canonical metadata itself and validates seasons, actual episode numbers and movie runtime before saving.
- **Responsive search.** Two characters minimum, a 300 ms debounce, request abortion and an active-request guard prevent old results replacing new ones. Detail and season requests also ignore obsolete responses.
- **TMDB ranking.** All uses `/search/multi` with people removed; movie/TV filters use their dedicated endpoints. The first page yields up to 20 suggestions. There is no custom fuzzy reranking or promise that a partial or misspelled title will match.
- **Small in-memory cache.** Successful TMDB responses have a five-minute lifetime, at most 128 entries per process. Errors are not cached. No persistent search cache or Redis.
- **Minimal story exposure.** Plot summaries, cast and episode titles are never returned to the browser. Season and episode selectors show numbers. Posters and titles are catalogue content and can still reveal information; there is no narrative spoiler-protection engine yet.
- **Progress semantics.** TV saves the last episode fully completed, not the episode currently playing. Season 0 means Specials. A selected position is a bookmark, not proof of sequential viewing or a claim that earlier specials were watched. No season/series completion inference is made. Movies use whole minutes strictly below runtime when available; zero means Not started, finishing means Completed. If TMDB has no runtime, positive minutes up to 10,000 are accepted.
- **Failure behavior.** Missing/rejected tokens, provider timeouts, network failures, rate limits, missing titles, missing images and empty searches have explicit states. Errors do not echo upstream response bodies or tokens. Saves stay disabled until the selection is valid.

## API

Interactive documentation: **http://127.0.0.1:8000/docs**.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Local readiness and token presence; does not validate the token |
| GET | `/api/search?query=Dar&media_type=all` | Suggestions (`all`, `movie`, `tv`) |
| GET | `/api/stories/{movie\|tv}/{source_id}` | Safe metadata and available seasons/runtime |
| GET | `/api/stories/tv/{source_id}/seasons/{season}` | Actual episode numbers without titles |
| GET | `/api/library` | Saved stories and progress |
| POST | `/api/library` | Validate and upsert a selection |

Example save body:

```json
{
  "media_type": "tv",
  "source_id": 70523,
  "progress": { "status": "in_progress", "season": 2, "last_completed_episode": 3 }
}
```

## Verification

```powershell
Set-Location D:\StoryBored
uv run pytest -q
uv run ruff check backend tests
uv run ruff format --check backend tests

Set-Location frontend
npm test
npm run build
npx prettier --check .

# Use your installed Edge, or omit this and run `npx playwright install chromium`.
$env:PLAYWRIGHT_CHANNEL = 'msedge'
npm run test:e2e
```

Browser tests require free ports 8000 and 8001 and a built frontend. They start isolated FastAPI apps using temporary SQLite databases; one receives a synthetic TMDB transport and the other explicitly has no token. They never read your token or modify your normal shelf. Tests run in desktop and mobile viewports. Browser screenshots are written to `.local/screenshots`; failure traces go under `frontend/test-results`.

Backend tests cover provider filtering, identity collisions, metadata whitelisting, missing credentials, upstream errors, cache reuse, invalid progress, specials, atomic upserts, configuration and persistence after creating a fresh app. Frontend tests exercise debounce, cancellation, stale-response rejection, clearing and retry. Browser tests cover the full save/reload/edit flow, movie progress, empty/error states and missing-token setup.

See [docs/verification.md](docs/verification.md) for the actual run results and remaining limitations.

## Project map

```text
backend/           FastAPI routes, settings, TMDB adapter, validation, SQLite
frontend/src/      React interface, search hook, styling, component tests
frontend/e2e/      Full-stack browser tests
tests/             Backend tests and isolated browser-test servers
data/              Existing data directories; local SQLite file created at runtime
docs/              Verification notes
src/storybored/     Original Python package, unchanged
```

The existing `backend/llm`, `backend/story_engine`, data subdirectories, `evaluation`, `experiments`, `prompts`, and Python NumPy/Pandas dependencies remain available for later work.

## TMDB credits and references

This product uses the TMDB API but is not endorsed or certified by TMDB.

The visible Credits section links to TMDB and displays their official logo, without altering its colors or proportions. The unchanged logo is bundled at `frontend/public/tmdb-logo.svg` from [TMDB's official asset](https://www.themoviedb.org/assets/2/v4/logos/v2/blue_square_2-d537fb228cf3ded904ef09b136fe3fec72548ebc1fea3fbbd1ad9e36364db38b.svg). Posters are constructed from TMDB's image configuration. External posters and optional Google Fonts require network access; local font and poster fallbacks keep the layout usable.

Implementation references, consulted 8 December 2026:

- [Application authentication](https://developer.themoviedb.org/docs/authentication-application)
- [Multi search](https://developer.themoviedb.org/reference/search-multi), [movie search](https://developer.themoviedb.org/reference/search-movie), [TV search](https://developer.themoviedb.org/reference/search-tv)
- [Movie details](https://developer.themoviedb.org/reference/movie-details), [TV details](https://developer.themoviedb.org/reference/tv-series-details), [season details](https://developer.themoviedb.org/reference/tv-season-details)
- [Image URLs](https://developer.themoviedb.org/docs/image-basics) and [configuration](https://developer.themoviedb.org/reference/configuration-details)
- [Attribution and usage FAQ](https://developer.themoviedb.org/docs/faq), [approved logos](https://www.themoviedb.org/about/logos-attribution)

Review TMDB's current terms before public or commercial distribution.
