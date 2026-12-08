# Local verification — 8 December 2026

## Result

The React/FastAPI prototype is implemented in `D:\StoryBored`. Existing directories, the original `src/storybored/__init__.py`, Python version, author information, NumPy/Pandas dependencies, and existing `.env.example` comments were preserved. No credentials were created or supplied.

| Check | Actual result |
| --- | --- |
| Backend `uv run pytest -q` | 38 passed |
| Frontend `npm test` | 4 passed |
| Full-stack Playwright, installed Edge | 8 passed across desktop and mobile viewports |
| Production frontend build | Passed; FastAPI can serve `frontend/dist` |
| Ruff lint and format | Passed |
| Prettier format check | Passed |
| Git whitespace checks | Passed |
| npm dependency installation audit | 0 reported vulnerabilities at installation |
| Normal application smoke check | `/`, `/docs` and `/api/health` returned 200; shelf loaded empty; search returned the expected 503 `tmdb_not_configured` |

The browser tests use the real React build, FastAPI routes and SQLite writes. Only the upstream TMDB transport is replaced by explicit synthetic fixtures. They demonstrate `Dar → Dark → Season 2 → Episode 3 → Save`, reload persistence, opening the saved editor, resetting the episode on a season change, movie minutes/completion, no duplicate shelf entries, empty search, rate limits, recovery and the missing-token screen. Desktop and mobile screenshots were inspected; horizontal overflow assertions passed. The official TMDB logo is bundled locally and remains visible when offline.

The first browser run passed 7/8 checks; the remaining check had an ambiguous test locator while the shelf was still loading. The locator was narrowed to the setup message, and the full 8-check run passed. There was no production behavior failure behind that locator issue.

## Files added or changed

| Files | Change |
| --- | --- |
| `backend/__init__.py`, `backend/config.py`, `backend/app.py` | Backend package, root `.env` settings, API routes, local write origins and built UI serving |
| `backend/tmdb.py` | Server-side bearer authentication, bounded TTL cache, search filters, metadata whitelist, poster configuration and upstream errors |
| `backend/models.py`, `backend/database.py` | Progress validation, separate story/progress tables and transactional upserts |
| `frontend/package.json`, `frontend/package-lock.json`, `frontend/vite.config.js`, `frontend/index.html` | Locked React/Vite application, scripts, local API proxy and page entry |
| `frontend/src/App.jsx`, `frontend/src/api.js`, `frontend/src/useSearch.js`, `frontend/src/main.jsx`, `frontend/src/styles.css` | Search, selection, progress editor, shelf, 300 ms debounce, stale-request protection and responsive layout |
| `frontend/public/favicon.svg`, `frontend/public/tmdb-logo.svg` | App icon and unmodified official TMDB credit logo |
| `frontend/.prettierrc.json`, `frontend/.prettierignore` | Frontend formatting configuration |
| `frontend/src/test-setup.js`, `frontend/src/useSearch.test.jsx` | Debounce, cancellation, stale-response, clear/filter and retry checks |
| `frontend/playwright.config.js`, `frontend/e2e/story-selection.spec.js` | Desktop/mobile full-stack browser checks |
| `tests/__init__.py`, `tests/test_api.py`, `tests/e2e_server.py`, `tests/unconfigured_server.py` | Backend tests and isolated browser-test servers |
| `.env.example`, `.gitignore` | TMDB/database configuration examples; ignore secrets, SQLite, tools and generated files |
| `pyproject.toml`, `uv.lock` | Backend and test dependencies; project metadata and test/format configuration |
| `README.md`, `docs/verification.md` | Windows setup/run commands, API contract, decisions, official source links and this verification record |

Ignored local artifacts include installed dependencies, `frontend/dist`, screenshots in `.local/screenshots`, and the temporary npm bootstrap in `.tools`. Browser tests use temporary databases outside the application data folder. The normal application creates `data/storybored.sqlite3` when it starts.

## Limits and remaining setup

- **Live TMDB verification is blocked by the absent API Read Access Token.** No authenticated TMDB search, detail or poster API request was claimed as tested. The user must configure the root `.env`, restart the backend and try the live acceptance flow.
- The public official logo URL returned HTTP 200 and was downloaded unchanged for attribution. This is separate from authenticated catalogue API verification.
- Python's test client emits an upstream deprecation warning about its `httpx` compatibility layer; all tests pass. The production HTTP adapter continues to use `httpx` normally. Node also emitted a harmless conflicting color-output environment warning during Playwright runs.
- npm was initially missing from PATH. A temporary npm CLI was downloaded from the official npm registry under ignored `.tools` to install and verify the frontend. Standard ongoing development should use a Node installation that includes npm.
- The catalogue uses English metadata, TMDB ordering and one page of results. Real partial-title/typo matching remains provider-dependent.
- One local shelf, no authentication or user separation. No LLM, books, Redis, narrative summaries or spoiler-protection engine. Only identification metadata and viewing positions are displayed.

Official TMDB reference links, attribution requirements, and detailed design decisions are recorded in [README.md](../README.md).

## Preview running after implementation

The normal application was started at **http://127.0.0.1:8000** with an empty local shelf. It is bound to this computer only and uses the real TMDB adapter, which reports a missing token. Logs are in `.local/server.stdout.log` and `.local/server.stderr.log`; its process ID is recorded in `.local/server.pid`.

To stop this preview and restart after configuring `.env`, run in PowerShell during this session:

```powershell
Set-Location D:\StoryBored
Stop-Process -Id (Get-Content -LiteralPath .local\server.pid)
uv run uvicorn backend.app:app --host 127.0.0.1 --port 8000
```

The restarted foreground server can be stopped with Ctrl+C. After a computer restart, the old PID file is stale; use the regular README startup commands instead.
