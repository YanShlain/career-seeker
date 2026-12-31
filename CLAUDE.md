# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Career hunter (formerly ReverseRecruiter) is a personal, single-user local tool: search LinkedIn jobs (via a LinkedIn MCP server), open them in browser tabs to apply manually, and track an application pipeline. Requirements are in `docs/original_requirements.md`; the architecture plan is in `plan.md`. The README documents every REST endpoint with curl examples.

## Where to find things

| You want to change… | Look in |
|---|---|
| A REST endpoint | `backend/api/routers/<area>.py` (`health`, `session`, `search`, `exclusions`, `pipeline`); request/response models in `backend/api/models.py` |
| Wiring (which store/gateway/scorer is used) | `backend/api/dependencies.py` (composition root), app setup and the `/api/v1` prefix in `backend/main.py` |
| Search flow, caching, scoring order | `backend/services/search_service.py` (`run_search`, `start`, `iter_chunks`, `_reusable`; upserts `positions`, drops excluded companies/ids) |
| Progress stage / interview rules | `backend/services/pipeline_service.py`; stages in `backend/domain/enums.py` |
| Entities (`Job`, `PipelineJob`, `ProfileSnapshot`) | `backend/domain/entities.py`; interfaces in `domain/gateways.py`, `domain/repositories.py` |
| How LinkedIn page text becomes data | `backend/infrastructure/linkedin_mcp/gateway.py` (parsers + `MockLinkedInGateway`); MCP protocol in `client.py` |
| Match score | `backend/infrastructure/scoring/rules_scorer.py` (the only scorer; LLM scoring was removed) |
| Company growth / "Fast growing" parsing | `backend/domain/company_growth.py` (entity fields in `domain/entities.py`) |
| Persisted data | `backend/infrastructure/json/`: `DATA_DIR/pipeline_jobs.json`; `backend/infrastructure/sqlite/store.py`: `DATA_DIR/history.db` (`positions`, `applications`, `excluded_companies`, `excluded_positions`, `last_search`). `DATA_DIR` defaults to `%LOCALAPPDATA%\career-seeker`, which Compose also mounts; mock runs use the git-ignored `data/` |
| Env vars / defaults | `backend/config.py` |
| UI pages | `frontend/src/pages/SearchPage.tsx` (keywords, score and pages filled from the last search; location `Israel`, age 30 and unticked work types on every load, set in `SearchContext.tsx`, while the API keeps its own defaults; Keywords and Location are `RecentInput.tsx` boxes with the last 5 unique values from `GET /search/recent`, table `recent_searches`, X exclusions, Status button opens the details panel; on return it resyncs stages from `GET /pipeline` and drops rows set to `rejected`), `PipelinePage.tsx` (one table of staged jobs; its tab and heading read "History", the route and code still say pipeline); search form, results and the running search are kept in `frontend/src/state/SearchContext.tsx` (`SearchProvider` in `App.tsx`) |
| Look (table, status pills, chips, details pane) | `frontend/src/index.css` (tokens in `:root`, sections by comment). Status pill classes come from `STAGE_CLASS` in `JobTable.tsx`: `status-viewed` / `-applied` / `-active` (screening, interview) / `-won` (offer, hired) / `-rejected` / `-ended` (the rest) / `-na`; labels from `stageLabel`. `#` column first and fixed; "Date" column on History only (`showDate`). Company, Employees, Location and Work type are hidden by default (`DEFAULT_HIDDEN`, Columns button, `localStorage` `rr.jobTable.hiddenColumns`); company, location and work type then show under the job title (`JobSubline`). The e2e fixture shows every column; `e2e/layout.test.ts` covers the default |
| UI components | `frontend/src/components/JobTable.tsx`, `DetailsPanel.tsx` (progress stage, interviews); routes `/` and `/pipeline` in `App.tsx` |
| Frontend → backend calls and types | `frontend/src/api/client.ts` (the only place that calls `fetch`) |
| Opening a job on LinkedIn | the Position cell is a link (`target="_blank"`) in `frontend/src/components/JobTable.tsx`; there is no Apply flow |
| Tests | `tests/unit/` (parsers, scorer, services, MCP client, middleware), `tests/integration/test_api_*.py` (one file per router); fixtures in `tests/conftest.py` |
| Requirements / architecture / endpoint docs | `docs/original_requirements.md`, `plan.md`, `README.md` |

Endpoints (all under `/api/v1`): `GET /health`, `GET /ready`, `POST /session/ensure`, `POST /search/`, `GET /search/last`, `GET /search/recent`, `GET|POST /exclusions/companies` (the GET feeds the Excluded companies window, `ExcludedCompanies.tsx`), `POST /exclusions/positions`, `GET /pipeline`, `GET|PATCH /pipeline/{job_id}`, `POST /pipeline/{job_id}/viewed`, `POST /pipeline/{job_id}/interviews`, `PATCH|DELETE /pipeline/{job_id}/interviews/{event_id}`.

Search filters accepted by `POST /search/` (`SearchRequest` extends `SearchFilters` in `domain/search_filters.py`): `keywords`, `location`, `max_days_old` (default 7, null = any), `min_match_score` (default 60, null = any), `work_type` (list of `on-site`/`hybrid`, default both, `[]` = any), `max_pages` (1-10, default 3), plus pass-through `job_type`, `experience_level`, `easy_apply`, `sort_by`. Age, score and work type are post-filters in `SearchService.run_search` (every scored job is still stored in the pipeline); results sort newest first, then score. `max_days_old` is also mapped to the MCP `date_posted` bucket. The validated body is stored as the last search (`GET /search/last`, `null` if the stored value no longer validates). `scripts/mcp_list_search_tool.py` prints the MCP tool's input schema from a live server.

Load more: the MCP tool cannot start at a later page, so the button (`loadMore` in `SearchContext.tsx`) reruns the last search with 2 more pages, up to `MAX_PAGES` (10), through `POST /search/?load_more=true`, and merges rows by job id. `load_more` reuses every stored job that has text (`SearchRun.reuse_stored`) and does not overwrite the last search. The `start` event carries `has_more` when the MCP server's `pagination.reason` says so; running out of time adds a warning.

Company size: `Job`/`PipelineJob` carry `company_size` (bucket like `201-500`) and `employees_on_linkedin`, parsed from the posting's "About the company" block by `domain/company_size.py` (filled automatically from `description`, so stored jobs get them without a refetch). The results table (`JobTable.tsx`) sorts by header click (Shift+click adds a column to a multi-column sort; each column's funnel menu also has Sort / Then sort), reorders columns by drag (order saved in `localStorage` key `rr.jobTable.columnOrder`), and filters through a spreadsheet-style funnel menu per column: Employees, Growth and Score by one condition (`>=` or `<=`), every other column by a searchable checkbox list of its distinct values. Cells do not wrap; the table scrolls sideways inside `.table-scroll`. The search time shows as mm:ss.

Company growth: `Job`/`PipelineJob` also carry `headcount_growth_pct` (2-year company-wide growth) and the computed `fast_growing` (>= `FAST_GROWING_THRESHOLD_PCT`, evaluated at read time), parsed by `domain/company_growth.py` from the LinkedIn Premium "Exclusive Job Seeker Insights" block in `description`; null without Premium. Stored jobs whose description lacks that block are refetched by `SearchService._reusable` on every search that returns them. UI: sortable "Growth" column with a "Fast growing" tag.

Top applicant tag: `Job`/`PipelineJob`/`JobRow` carry `top_applicant` (LinkedIn's "You'd be a top applicant", Premium). It is not on the posting itself: `domain/top_applicant.py` reads it from the `search_jobs` page text, which has no job ids, so cards match jobs by title + company. The gateway returns `SearchHits` (a `list[str]` of ids plus the tagged cards); each search sets true/false on every job it returns, and null means never checked (or no page text came back). The "Top applicant only" chip on the Search page (`topOnly` in `SearchContext.tsx`, passed to `JobTable`) filters the shown rows by it; it is not sent with the search.

Feature work done with `/code-factory` keeps its design, plan, tests map and walkthrough in `docs/<job>/` and its machine state in `factory/jobs/<job>/`; the code stays in the folders above.

Adding a field end to end usually touches: `domain/entities.py` → the gateway parser (and `MockLinkedInGateway`) → `api/models.py` (`JobRow`) → `frontend/src/api/client.ts` types → the page/component, plus a test in `tests/unit` and `tests/integration`.

## Job: search-filters (done)

Walkthrough, design and progress are in `docs/search-filters/`. Adds search filters `max_days_old` (default 7), `min_match_score` (default 60), `work_type` (on-site/hybrid list) and `max_pages` (1-5), results sorted by published age then score, saved with saved searches, plus Playwright UI tests in `frontend/e2e/` (`npm test`, mock mode). Design, workplan and acceptance scenarios: `docs/search-filters/`. Tests are acceptance criteria; do not weaken them.

## Job: company-growth (done)

Adds `headcount_growth_pct` and `fast_growing` to `Job`/`PipelineJob`/`JobRow`. The value is parsed from the LinkedIn Premium insights block in the job text ("N%" / "Company-wide" / "2 year growth") by `domain/company_growth.py`, and `fast_growing` is computed against `FAST_GROWING_THRESHOLD_PCT` (default 30). Stored jobs without the block are refetched by `SearchService._reusable`. The UI gets a "Growth" column in `JobTable.tsx` and a line in `DetailsPanel.tsx`. SyncGTM was dropped. Design, walkthrough, workplan, failure modes and gate commands: `docs/company-growth/` (`walkthrough.md` has the interview deep-dive). Tests are acceptance criteria; do not weaken them.

## Job: jobs-table-sqlite (done)

Design, workplan, failure modes, gate commands and the interview walkthrough: `docs/jobs-table-sqlite/` (`walkthrough.md`; supersedes the rejected `docs/jobs-table-storage/`). Adds a SQLite file `DATA_DIR/history.db` (`backend/infrastructure/sqlite/store.py`: `positions`, `applications`, `excluded_companies`, `excluded_positions`, `last_search`), the endpoints `POST /exclusions/companies`, `POST /exclusions/positions` and `GET /search/last`, and removes saved searches. The results table drops Company size and Salary and gains column filters, Score/Growth highlights and X buttons. Tests are acceptance criteria; do not weaken them.

## Job: progress-status-column (done)

Design, workplan, failure modes, gate commands and the interview walkthrough: `docs/progress-status-column/` (`walkthrough.md`). Removes `LifecycleState` (and `POST /apply`, `POST /pipeline/confirm`, the Review queue, Skip, dimming) end to end; adds `ProgressStage.REJECTED` (the `applications` CHECK is rebuilt in place, rows kept). The Status column shows the latest `applications` stage (JSON `progress_stage` as fallback) as a button opening the details panel ("N/A" when none); Position becomes the LinkedIn link; the URL column goes; rejected positions never return in search results. Favicon `frontend/public/favicon.svg`. Tests are acceptance criteria; do not weaken them.

## Job: status-date-row-numbers (done)

Design, walkthrough, progress and gate commands: `docs/status-date-row-numbers/` (`walkthrough.md` has the interview deep-dive). Verified: pytest 344 passed, Playwright 83 passed. Adds `status_changed_at` (latest `applications` row, same row as the stage; `SqliteStore.latest_status_dates()`) to pipeline and search rows; a Pipeline-only sortable "Date" column (`14 Dec 2026`, local time, "—" when null); Applied in normal text, Rejected bold `#495057`; a fixed `#` row-number column in both tables (index in the server array, unchanged by sort/filter). Tests are acceptance criteria; do not weaken them.

## Branching

`dev` is the working branch; PRs target `dev`, not `main` (`main` only holds an unrelated initial commit).

## Commands

Backend (Python ≥3.12, managed with **uv**; run from the repo root):

```powershell
uv sync --extra dev                      # install incl. pytest
$env:MOCK_MCP="true"; $env:DATA_DIR="data"
uv run uvicorn backend.main:app --reload --port 8000
```

Tests (pytest, `asyncio_mode = "auto"`):

```bash
uv run pytest                                             # all
uv run pytest tests/unit                                  # unit only
uv run pytest tests/integration/test_api_pipeline.py      # one file
uv run pytest tests/unit/test_rules_scorer.py::test_name  # one test
uv run pytest -k "exclusion"                              # by keyword
```

`tests/conftest.py` forces `MOCK_MCP=true`, points `settings.data_dir` at a per-test `tmp_path`, and calls `reset_dependencies()` around every test. Use the `client` fixture (FastAPI `TestClient`) plus `search_job_ids` / `staged_job_id` for API tests.

Frontend (`frontend/`, React 18 + Vite + TypeScript + TanStack Query):

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # tsc -b && vite build (this is the type check; there is no lint script)
npx playwright install chromium   # once
npm test         # Playwright specs in frontend/e2e (starts its own mock-mode servers on :8000 and :5173; set E2E_API_PORT / E2E_WEB_PORT to use other ports while dev servers run)
```

Docker: `docker compose up --build` runs the LinkedIn MCP server, backend and frontend, with live LinkedIn data by default (`MOCK_MCP=true` for mock data). There is no linter/formatter configured for Python.

## Live LinkedIn MCP

Under Docker Compose the MCP server is the `linkedin-mcp` service (port not published; the backend connects to `http://linkedin-mcp:3001/mcp`). Sign in with the full link printed by the login service, including `#token=...`:

```powershell
docker compose stop linkedin-mcp
docker compose run --rm --service-ports linkedin-login
docker compose start linkedin-mcp
```

Let the login exit on its own or with Ctrl+C; a force-removed container leaves `Singleton*` lock files in the `linkedin-mcp-data` volume.

Without Docker, run the server on the host:

```powershell
uvx mcp-server-linkedin@4.31.0 --login   # one-time, opens a browser
uvx mcp-server-linkedin@4.31.0 --transport streamable-http --host 127.0.0.1 --port 3001 --path /mcp --tool-timeout 300
$env:MOCK_MCP="false"; uv run uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
```

- `--tool-timeout 300`: a 10-page search takes over two minutes and the server stops paging at 80% of this limit (default 180 s). The backend's `DEFAULT_TIMEOUT_SECONDS` (`client.py`) must stay above it.
- Version ≥4.31 is required (older ones return no job IDs from LinkedIn's redesigned search).
- The server rejects unknown Host headers (HTTP 421). Compose binds `0.0.0.0` with a bearer token (`MCP_TOKEN`) and allows the service name through `FASTMCP_HTTP_ALLOWED_HOSTS`.
- LinkedIn's redesigned search drops the `location` parameter (`section_errors.search_results.error_type == "filters_dropped"`) and reads the place from the query words instead, as the MCP tool docs advise. `McpLinkedInGateway.search_jobs` therefore never sends `location`: it appends `in <location>` to the keywords on the first call, with no warning. Other dropped filters are still returned in `SearchHits.warnings` (shown in the UI). The UI's default location is `Israel`.
- The server handles one tool call at a time (one shared browser), so parallelizing `get_job_details` gives no speedup. A first search takes 1–3 minutes per page (~25 jobs); there is no job cap, every job on `max_pages` pages (default 3) is fetched. Results stream to the UI in chunks of 5 (NDJSON when the request sends `Accept: application/x-ndjson`; `SearchService.start` + `iter_chunks`, router `_stream`). The UI's Stop button aborts that request; Starlette sees the disconnect and cancels the stream, so no further job is fetched (a page load in progress is abandoned, jobs already fetched stay stored). Switching to the Pipeline page does not stop a running search: the search state lives in `SearchProvider` (`frontend/src/state/SearchContext.tsx`) above the routes, so results and a running search survive a tab switch; closing or reloading the app stops it. `tests/integration/test_search_stop.py` checks this on a real uvicorn server. Speed comes from caching: the profile is cached for 30 minutes, and job details already stored are reused (`SearchService._reusable`).
- Verify with `POST /api/v1/session/ensure`. `GET /api/v1/ready` reports `"mcp": true` even when the server answers 421, so it only shows the server is reachable.
- On Windows, killing the uvicorn reloader can leave an orphaned worker still serving :8000 with old code/settings. If behavior looks stale, check which process and folder owns the port.

Env vars: `MOCK_MCP`, `MCP_BASE_URL` (default `http://127.0.0.1:3001/mcp`), `MCP_TOKEN`, `DATA_DIR` (default `%LOCALAPPDATA%\career-seeker`), `LOG_LEVEL`, `FAST_GROWING_THRESHOLD_PCT` (default 30; `backend/config.py`).

## Architecture

**Communication boundaries:** the frontend calls only the backend REST API under `/api/v1` (`frontend/src/api/client.ts`). Only the backend talks to the MCP server. The browser never calls MCP; it only `window.open`s LinkedIn job URLs.

Backend is layered (`backend/`):

- `domain/`: Pydantic entities (`Job`, `PipelineJob`, `ProfileSnapshot`), enums (progress stages incl. `rejected`, interview types), and `Protocol` interfaces: `ILinkedInGateway`, `IMatchScorer` (`gateways.py`), and `IJobStore`, `ISearchStore`, `IApplicationStore` (`repositories.py`).
- `services/`: the use cases. `SearchService` (ensure session → profile → `search_jobs` → per-job details → score → upsert into pipeline → sort → `merge_search_snapshot`), `PipelineService` (owns stage changes and interviews; writes `applications` rows when a progress stage is set).
- `infrastructure/`: adapters.
  - `linkedin_mcp/client.py`: a hand-rolled streamable-HTTP MCP client (initialize handshake, SSE parsing, reconnect on a 404 session, `isError` raised as `McpClientError`).
  - `linkedin_mcp/gateway.py`: `McpLinkedInGateway` parses the server's **page-text** output (profile sections, job-posting sections) into entities, and detects bot checks and session errors. `MockLinkedInGateway` returns canned data.
  - `json/`: JSON-file stores under `DATA_DIR`, all written through `atomic.write_json_atomic`. Every save rewrites the whole file (several MB), so `JsonJobStore` keeps the parsed file until its mtime or size changes and skips saves that change nothing.
  - `scoring/`: `RulesMatchScorer` (whole-phrase skill matching), the only scorer.
- `api/`: FastAPI routers, request/response models, and `RequestLoggingMiddleware`. `api/dependencies.py` is the composition root: `lru_cache` singletons pick mock vs real gateway from `settings.mock_mcp`. Any new cached dependency **must** be added to `reset_dependencies()`, or tests will leak state between runs.

Error flow: `McpClientError.code` (`session_expired`, `linkedin_blocked`, …) is mapped by services to `SearchServiceError` / `PipelineServiceError`, then by routers to HTTP responses of the form `{"detail": {"error": code, "message": ...}}` (`mcp_unavailable` → 503, `session_expired` → 401, `not_found` → 404).

Pipeline: there is no lifecycle state, Apply or Confirm. A job is in the pipeline when it has a progress stage (`viewed` → `applied` → `screening` → `interview` → `offer`/`hired`/`withdrawn`, or `rejected`/`closed`/`no_response`), set only through `PATCH /pipeline/{job_id}` with `progress_stage` (the details pane's Progress select) or `POST /pipeline/{job_id}/viewed` (opening the posting from the app: `viewed`, only when there is no stage). A row or Status click opens the pane on the right of the table. The shown stage is the latest `applications` row (`SqliteStore.latest_stages()`), falling back to the JSON `progress_stage`; `PipelineService.update` writes `applications` first, then the JSON. `rejected` positions are dropped from every search response (`SearchService.iter_chunks`). Re-running a search merges into existing records rather than resetting their state.

`scripts/` holds ad-hoc tools for poking a live MCP server (`smoke_test.py`, `test_mcp_profile.py`). These are not part of the pytest suite.
