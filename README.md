# THERMOGUARD backend

FastAPI backend for the THERMOGUARD dashboard. It serves **only** real telemetry from
`ecodc_sample_server_data.csv` (plus any real readings you ingest later). There is no mock,
random, simulated or back-filled data anywhere in the code, and a test fails the build if
`random`, `numpy.random` or `faker` is ever imported.

> Recommendation-only. This system does not connect to or control any cooling hardware.

- "Now" is the **latest timestamp in the data** (`as_of`), never the server clock.
- Every response includes `as_of` and `data_source`.
- A value that can't be computed from the data is returned as `null` with a `reason`
  (for example `"insufficient_data: 3 point(s), minimum is 4"`).

---

## 1. Run it

### One-click local run (Windows) — works without Render or Firebase

1. Install **Python 3.12** (tick "Add to PATH") and **Node.js LTS**.
2. Put your Gemini keys in `.env` (created from `.env.example` on first run):
   `GEMINI_API_KEYS=key1,key2,key3,key4,key5`
3. Double-click **`run-local.cmd`** (or `powershell -ExecutionPolicy Bypass -File run-local.ps1`).

It checks Python/Node, creates `.env` if missing, installs dependencies the first time, starts the
API (`http://localhost:8000`) and the dashboard (`http://localhost:5173`) in two windows, waits for
the API to be healthy, reports how many Gemini keys were loaded, and opens the browser.
Close the two "THERMOGUARD" windows to stop. `-Install` forces a dependency reinstall.
Add `?nointro` to the dashboard URL to skip the intro.

The local dashboard (`npm run dev`) always talks to the local API (`frontend/.env.development`),
so it keeps working if the hosted site or Render is down. Gemini keys live only in the backend
`.env`; never put them in a `frontend/.env*` file (anything prefixed `VITE_` is shipped to browsers).

### Environment variables (backend `.env`, or Render → Environment)

| Variable | Local `.env` | Render | Purpose |
|---|---|---|---|
| `GEMINI_API_KEYS` | your keys, comma-separated | same (secret) | Assistant keys; on a quota/limit error the next key is used automatically |
| `GEMINI_API_KEY_1` … `_5` | optional | optional | Alternative to the comma list (both forms combine, duplicates removed) |
| `GEMINI_MODEL` | `gemini-2.5-flash` | same | Gemini model |
| `GEMINI_RATE_LIMIT_COOLDOWN_S` | `60` | same | Rest time for a key after a per-minute limit (if Google gives no retry delay) |
| `GEMINI_DAILY_QUOTA_COOLDOWN_S` | `3600` | same | Rest time for a key after a daily-quota error |
| `ASSISTANT_MAX_REQUESTS_PER_MIN` | `20` | same | App-side cap on assistant questions |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | `https://thermoguard.web.app,https://thermoguard.firebaseapp.com,http://localhost:5173` | Allowed dashboard origins |
| `DB_PATH` | `thermoguard.db` | `/tmp/thermoguard.db` | SQLite file (ack/dismiss state, read alerts, ingested rows) |
| `DATA_FILE` | `ecodc_sample_server_data.csv` | (default) | Source CSV |
| `DATA_FILE_POLL_S` | `2` | `2` | Seconds between checks for on-disk `DATA_FILE` changes (`DataFileWatcher`); reloads & emits `data_ingested` SSE |
| `CONFIG_FILE` | `config.yaml` | (default) | Thresholds, airflow constants, and model settings |
| `TOPOLOGY_FILE` | empty | (default) | Optional rack → row/zone map |
| `WATCH_DIR`, `WATCH_INTERVAL_S` | empty, `10` | (unset) | Optional folder watcher for new CSVs |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | optional | optional (secret) | Optional Supabase Postgres & Auth persistence (`telemetry_settings`, `telemetry_rec_decisions`, `telemetry_read_alerts`, `operators` / GoTrue auth) |
| `AUTH_SECRET` | optional | recommended (secret) | Secret key used to sign HMAC `tg1.` bearer tokens (random per process if unset) |
| `THERMOGUARD_OPERATORS_JSON` | optional | optional (secret) | Optional server-side JSON operator credentials when Supabase Auth is not used |
| `LOG_LEVEL` | `INFO` | `INFO` | Logging |
| `PYTHON_VERSION` | — | `3.12.7` (or rely on `.python-version`) | Render native-Python runtime version |

A variable already set in the real environment wins over `.env` (so Render's settings are never
overridden by a stray file). `.env` may be saved as UTF-8, UTF-8 with BOM or UTF-16 (PowerShell's
default); quotes and `# comments` are handled.

### Manual run

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
uvicorn app.main:app --reload --port 8000
# second terminal:
cd frontend
npm install
npm run dev
```

- API: `http://localhost:8000/api/v1/...`
- OpenAPI docs: `http://localhost:8000/docs`
- Tests: `python -m pytest -q`

Docker:

```powershell
docker build -t thermoguard .
docker run -p 8000:8000 -e CORS_ORIGINS=http://localhost:5173 -v thermoguard-data:/data thermoguard
```

### Configuration

| File | Purpose |
|---|---|
| `.env` | Paths, `CORS_ORIGINS`, optional `WATCH_DIR`, `DB_PATH`, `LOG_LEVEL` |
| `config.yaml` | All thresholds and model settings: temperature bands (20 / 27 / 32 °C), active-rack power (500 W), plausibility ranges (including optional `supply_air_temp_c`), forecast horizons and min points, anomaly multiplier, guardrail headroom (3 °C), rebalance utilization limits, energy integration method, and `airflow` (`rack_inlet_area_m2`, `air_density_kg_m3`, `air_specific_heat_j_kg_k`) |
| `config/topology.json` | **Optional.** `{"RACK-01": {"row": "A", "zone": "Z1"}, ...}`. Without it the heatmap is a plain grid, `row`/`zone` are `null`, and rebalancing searches the whole fleet. Nothing about rows, aisles or CRAH zones is invented. |

SQLite (`DB_PATH`) stores ingested readings (so they survive restarts), recommendation
acknowledge/dismiss status, alert read state, and the folder watcher's list of processed files.

## 2. Ingest more data

All dashboard endpoints reflect ingested data immediately, without a restart. Each successful
ingest increments `data_version` and sends one SSE event on `/api/v1/stream`.

- **CSV upload:** `POST /api/v1/ingest/csv` (multipart, field `file`). It uses the same columns as the original file (plus the optional `supply_air_temp_c` column; blank cells stay unmeasured `NaN`).
- **JSON:** `POST /api/v1/ingest/readings` with an array of `{timestamp, rack_id, temperature_c, power_consumption_w, airflow_m_s, server_utilization_pct, cooling_power_w}` (optional `supply_air_temp_c`).
- **CSV file watcher (`DataFileWatcher`):** polls `DATA_FILE` every `DATA_FILE_POLL_S` seconds (default `2`) and reloads automatically when the file changes on disk, emitting `data_ingested` over SSE.
- **Folder watcher:** set `WATCH_DIR=incoming` in `.env`. Every new `*.csv` there is ingested once and recorded by (name, size, mtime). Files are never moved or modified.

### Replay (`X-Replay-At` & `/api/v1/timeline`)

- `GET /api/v1/timeline` returns every distinct reading timestamp in the dataset (never filtered by replay).
- Sending the request header `X-Replay-At: <ISO timestamp>` returns a read-only `ReplayView` containing only rows with `timestamp <= X-Replay-At` (snapping to the reading at or before that time). A timestamp before the first reading or an unparseable value returns **422**.
- The dashboard can step through these real readings at `2s`, `5s`, or `10s` (default `2s`, starting static on the latest reading with `live_enabled: false`), configurable via `GET`/`POST /api/v1/settings` (persisted in SQLite `ui_settings` and Supabase `telemetry_settings` when configured).

### Airflow Loop (`/api/v1/airflow-loop`)

- `GET /api/v1/airflow-loop?rack_id=` models the closed cooling loop per rack (`supply_air_c` → `inlet_air_c` → `heat_added_w` → `exhaust_air_c` → `cooling_power_w`) plus facility totals, labelling each stage as `measured`, `calculated`, or `not_available`:
  - **Supply air:** uses the optional `supply_air_temp_c` CSV column when present and non-blank (`measured`); otherwise assumes steady-state `supply_air_c = inlet_air_c` (`calculated`).
  - **Exhaust air:** `inlet_air_c + power_consumption_w / (air_density_kg_m3 × airflow_m_s × rack_inlet_area_m2 × air_specific_heat_j_kg_k)`. Configured with `airflow.rack_inlet_area_m2: 0.5` in `config.yaml` (set to `null` to report `null` / `not_available` with a reason instead).

Rules:
- **Validation:** required columns, ISO-8601 timestamps, finite numbers, plausible ranges (`config.yaml`), and no duplicate (timestamp, rack_id) pairs within one input. Nothing is clipped, filled or imputed.
- **All-or-nothing batches:** if any row is invalid, the request returns **422** with an error list (`row`, `column`, `value`, `message`) and nothing is stored.
- **Duplicates:** a row whose (timestamp, rack_id) already exists with identical values is counted in `duplicates_skipped`. If the values differ, it is reported in `conflicts`. Existing data is never overwritten.
- **Startup:** invalid rows in the startup CSV are excluded and listed in `GET /meta` → `load_errors`.

## 3. Formulas

| Quantity | Formula |
|---|---|
| Band / status | cool `< 20` → normal; normal `20 ≤ t < 27` → normal; elevated `27 ≤ t < 32` → **warning**; critical `t ≥ 32` → **critical** (configurable) |
| Active rack | `power_consumption_w > active_power_w` (500 W) at the latest timestamp |
| System status | critical if any rack is critical, else warning if any is warning, else normal |
| **Partial PUE** (cooling overhead ratio) | `(Σ IT W + Σ cooling W) / Σ IT W`. This is **not** a full PUE: the data has no lighting, UPS or distribution losses. |
| Cooling % of IT | `100 × Σ cooling W / Σ IT W` |
| Sampling interval | median gap between consecutive distinct timestamps (1 h for this file) |
| Time range | `latest − range ≤ timestamp ≤ latest` (start inclusive), using only timestamps that exist |
| **Forecast** | Per rack, OLS `temperature = a + b·hours`, using the rack's last ≤ `max_points` readings. Horizons are `+1, +2, +3` sampling intervals. Prediction interval: `ŷ ± t(0.975, n−2) · s · √(1 + 1/n + (x0 − x̄)²/Sxx)`, where `s = √(SSE/(n−2))`. Needs `min_points` (4); otherwise `null` + `insufficient_data`. |
| Risk level | `high` if any point forecast ≥ 32 °C, `elevated` if ≥ 27 °C, `watch` if slope > 0 or utilization > fleet average, else `low` |
| **Anomaly model** | Pooled OLS across all racks and timestamps: `temperature_c ~ 1 + power_consumption_w + airflow_m_s + server_utilization_pct`. `residual = measured − expected`. A reading is flagged when `residual > 2 × residual_std`, with `residual_std = √(SSE/(n−4))`. Needs ≥ `min_samples` (20). On this file: n = 50, R² = 0.74, residual_std = 1.33 °C, threshold = 2.65 °C. |
| **Energy** | Trapezoidal: `E = Σ_racks (P_i + P_{i+1})/2 × Δt_h`; rectangular (left Riemann): `E = Σ P_i × Δt_h`. Only racks present at both ends of an interval are integrated. Intervals longer than 1.5 × the sampling interval are reported as gaps, not integrated. |
| Rack efficiency | `Σ cooling_power_w / Σ power_consumption_w` over the window, ranked ascending. `efficiency_gap_vs_best` is the difference from the best rack. This is an observation, not a saving. |
| Rebalance amount | `shift_pct = (source_util − target_util)/2`; `shift_W = shift_pct × source_power / source_util` (the source rack's observed W per utilization point) |
| `estimated_cooling_kw_delta` | `(target °C − current °C) / β_cooling / 1000`, where `β_cooling` comes from `temperature_c ~ 1 + cooling_power_w + power_consumption_w`. It is only used when `β_cooling < 0` and \|t\| ≥ 2. **In this file β = +0.065 °C/W (t = 6.3)**: cooling rises with temperature because both follow IT load. So the field is `null` with that reason. |

### Recommendation rules and guardrails

- **INSPECT**: the rack is anomalous at the latest timestamp. Ranked above every cooling change.
- **INCREASE**: the rack is critical, or its max point forecast is ≥ the warning threshold. If the rack is also anomalous, the text says to inspect first.
- **REBALANCE**: the rack is warning/critical with utilization ≥ 75 %, and there is a rack in the same row (or the whole fleet, without topology) at ≤ 60 % utilization and below 27 °C.
- **REDUCE**: only if every guardrail passes (enforced in `app/optimizer.py::reduction_blockers`, unit-tested):
  - **G1**: no reduction when the rack is at or above 27 °C.
  - **G2**: every horizon's point forecast must be ≤ 27 − 3 = 24 °C. No forecast means no reduction.
  - **G3**: no reduction when the rack is anomalous, or when the anomaly model is unavailable.
  - **G4**: if any rack is critical, safety status is critical and only racks that individually pass G2 may reduce.
  - **G5**: no CRAH fan speeds or setpoints are ever stated.

Every recommendation carries an `evidence` object with the exact data values that triggered it.
Acknowledge and dismiss only write a status row to SQLite.

## 4. curl examples

```bash
B=http://localhost:8000/api/v1
curl $B/health
curl $B/meta
curl "$B/overview?range=24h"
curl "$B/racks?search=rack-0&status=warning&sort=temp&order=desc"
curl "$B/racks/RACK-03?range=6h"
curl "$B/heatmap"
curl "$B/heatmap?timestamp=2026-12-11T11:00"
curl $B/predictions
curl $B/predictions/RACK-05
curl "$B/recommendations?type=REDUCE"
curl -X POST $B/recommendations/INCREASE-RACK-05-20261211T1300/acknowledge
curl -X POST $B/recommendations/INCREASE-RACK-05-20261211T1300/dismiss
curl $B/optimization/summary
curl "$B/energy?range=all"
curl "$B/alerts?limit=20&since=2026-12-11T12:00"
curl $B/alerts/unread-count
curl -X POST $B/alerts/read -H "Content-Type: application/json" -d '{"ids": ["RACK-02-WARNING-20261211T1300"]}'
curl -X POST $B/alerts/read -H "Content-Type: application/json" -d '{}'          # mark all read
curl -X POST $B/ingest/csv -F "file=@new_readings.csv"
curl -X POST $B/ingest/readings -H "Content-Type: application/json" -d @new_readings.json
curl -N $B/stream                                                                # SSE; waits for ingests
```

Recommendation and alert ids are deterministic: `TYPE-RACK-YYYYMMDDTHHMM` (REBALANCE adds
`-TO-<target>`), and `RACK-TYPE-YYYYMMDDTHHMM` for alerts. List them first to get current ids.

## 5. Dashboard page → endpoints

| Page | Endpoints |
|---|---|
| Overview | `GET /overview?range=`, `GET /alerts/unread-count`, `GET /stream` |
| Rack Intelligence | `GET /racks?search=&status=&sort=&order=`, `GET /racks/{rack_id}?range=` |
| Thermal Heatmap | `GET /heatmap?timestamp=` (step through `available_timestamps`) |
| Airflow Loop | `GET /airflow-loop?rack_id=` |
| AI Predictions | `GET /predictions`, `GET /predictions/{rack_id}` |
| Cooling Optimization | `GET /recommendations`, `POST /recommendations/{id}/acknowledge`, `POST /recommendations/{id}/dismiss`, `GET /optimization/summary` |
| Energy Analytics | `GET /energy?range=` |
| Settings | `GET /settings`, `POST /settings`, `GET /timeline`, `GET /meta` |
| Header / notifications / replay | `GET /alerts?limit=&since=`, `GET /alerts/unread-count`, `POST /alerts/read`, `GET /meta`, `GET /health`, `GET /timeline`, `X-Replay-At` |

### Dashboard elements that must change

The data can't support these as currently designed:

1. **"PUE"** → relabel as **"Partial PUE (cooling overhead)"** and show the formula. It is not a full PUE.
2. **Savings, "optimised vs baseline" cooling, kW/kWh/$ saved** → remove. There is no measured before/after data. Use `efficiency_benchmark` / `efficiency_gap_vs_best`, labelled as an observation.
3. **Forecast horizons of 15 / 30 / 60 min** → **+1 h / +2 h / +3 h** (multiples of the inferred sampling interval).
4. **"AI" / "neural" / "trained model" / "% confidence" labels** → "OLS linear trend", with `n_points`, `r_squared` and a 95 % prediction interval. Most racks have R² < 0.3 on 5 points, so mark forecasts as indicative.
5. **Airflow in m³/s or CFM** → **m/s** (air velocity), exactly as in the data.
6. **CRAH units, zones, aisles, row layout, fan speeds, setpoints** → hide unless `config/topology.json` exists. The heatmap is a plain grid of 10 racks. Recommendations talk about racks and cooling capacity, never fan speeds or setpoints.
7. **Supply/return air temperature, ΔT, humidity, dew point** → not in the data; remove.
8. **Facility-wide power (lighting, UPS losses), energy cost, carbon** → not in the data; remove.
9. **Per-recommendation "estimated kW impact"** → show `null` with `estimated_cooling_kw_delta_reason`.
10. **"Live demo" badges, ticking clocks, "2 min ago" against the browser clock** → relative times must be measured from `as_of`. The UI should update only on `/stream` `data_ingested` events.
11. **Range picker 7d / 24h** → keep it, but the window only contains the 5 hourly readings that exist (09:00–13:00).
12. **Model accuracy / training metrics** → replace with the real fit statistics (`r_squared`, `residual_std`, `n_samples`).

## 6. Limitations of this dataset

- **Only 10 racks and 5 hourly readings** (2026-12-11 09:00–13:00), 50 rows in total.
  - Forecasts use 5 points with 3 degrees of freedom, so prediction intervals are wide (often ±10 °C).
  - The anomaly model is fitted in-sample on 50 rows.
  - Energy totals cover only 4 hours.
- **No topology**: no rows, aisles or CRAH zones. Zone features are disabled unless you supply one.
- **No supply/return temperature or setpoints**: cooling effectiveness can't be modelled.
- **No causal cooling signal**: the observed cooling-vs-temperature relationship is positive (confounded by IT load), so the effect of changing cooling can't be estimated.
- **No facility overhead** (lighting, UPS, distribution): only partial PUE is possible.
- **Hourly sampling**: energy integration assumes linear (trapezoidal) change between samples; short spikes are invisible.
- Anomaly flags and alerts are recomputed over all data whenever new data is ingested, so historic flags can change as the model gets more samples.

## 7. Layout

```
app/
  main.py          app factory, CORS, router mounting, folder watcher lifecycle
  config.py        .env settings + config.yaml + optional topology
  models.py        Pydantic v2 response/request schemas
  data_store.py    in-memory DataFrame, SQLite persistence, SSE subscribers, cache
  ingest.py        validation (no imputation) + folder watcher
  analytics.py     banding, windows, snapshots, partial PUE, time series
  forecast.py      per-rack OLS trend + prediction intervals + risk
  anomaly.py       pooled OLS expectation, residuals, flags
  optimizer.py     recommendations + guardrails + cooling-effect check
  energy.py        energy integration, ratios, rack efficiency
  airflow.py       cooling-loop stage calculations and provenance
  alerts.py        threshold-crossing and anomaly alerts, de-duplicated
  supabase_client.py optional Supabase PostgREST & Auth client
  security.py      HMAC bearer tokens, env operator lookup & route auth dependency
  services.py      cached accessors + X-Replay-At ReplayView resolution
  routers/         meta, overview, racks, heatmap, airflow, predictions, optimization, energy, alerts, ingest, stream, settings, auth, assistant
tests/             pytest suite, run against the real CSV
```

## 8. Frontend (`frontend/`)

Vite + Tailwind (tokens from `DESIGN.md`) + Chart.js, no framework. It follows the design in
`code.html` / `screen.png`, with every value read from the API. Pages: Overview, Rack Intelligence,
Thermal Heatmap, Airflow Loop, AI Predictions, Cooling Optimization, Energy Analytics, Alerts & Events, Settings.

```powershell
cd frontend
npm install
npm run dev          # http://localhost:5173, uses VITE_API_BASE from .env.development
npm run build        # production build uses .env.production (Render URL)
```

Changes from the static design, because the data cannot support the originals:

| Design element | Now |
|---|---|
| Energy Saved Today, "-0.05 optimized", "Save 4.2 kW" | Removed. A **Racks & alerts** KPI took its place; energy page shows the best-rack benchmark as an observation |
| "1.43 PUE" | **Partial PUE** with formula tooltip |
| Live UTC clock, "2 min ago" | **Data as of** the latest timestamp; relative times measured from it |
| Fan speed, CFM, CRAC units, "Apply AI Fix", "Execute Rec" | Removed. Recommendations show evidence and **Acknowledge / Dismiss** (status only) |
| "Optimization Mode: AI Auto", "Run Diagnostics", "Export Telemetry" | Replaced by a **Recommendation-only** badge and Refresh |
| "30-min horizon", "Confidence 94.2%" | **+1 h** horizon, **R²**, n and 95 % prediction interval |
| 12-rack 4×3 grid, "Bengaluru DC-01", uptime/TLS footer | The 10 racks in the data; footer shows the data source and row count |
| One chart mixing kW and °C | Two charts (temperature, power), each with its own axis |

## 9. Gemini assistant (multiple API keys with automatic failover)

`POST /api/v1/assistant/ask` sends Gemini a JSON snapshot of the real data (fleet KPIs, every
rack's latest reading, forecasts, anomaly model, recommendations, recent alerts, and optionally one
rack's history). Gemini is instructed to answer only from it. Answers are returned as text labelled
AI-generated and are never used as data.

Keys (server-side only, never in the frontend or git):

```
GEMINI_API_KEYS=key1,key2,key3,key4,key5
```

Behaviour (`app/llm.py`, tested in `tests/test_assistant.py`):
- The current key is used until it fails. Then the **same request is retried on the next key** automatically.
- **429 / RESOURCE_EXHAUSTED:** the key cools down for Gemini's `retryDelay` (default 60 s); 1 h when the *daily* quota is hit.
- **Invalid or forbidden key:** the key cools down for 6 h. **5xx or network error:** 15 s, then the next key.
- A malformed request (400 that is not a key problem) fails fast without burning the other keys.
- If every key is cooling down, the API returns 503 with `Retry-After`.
- `GET /api/v1/assistant/status` shows each key slot (masked to the last 4 characters), availability and cooldown.
- `ASSISTANT_MAX_REQUESTS_PER_MIN` (default 20) limits calls per server process to protect the quotas.

```bash
curl -X POST $B/assistant/ask -H "Content-Type: application/json" -d '{"question":"Why is RACK-05 high risk?","rack_id":"RACK-05"}'
curl $B/assistant/status
```

## 10. Deployment

**Backend → Render** (`render.yaml` blueprint, Docker, free plan):
1. Render dashboard → **New → Blueprint** → pick `sushanthns05/Thermoguard`. It creates `thermoguard-api`
   (current live service URL `https://thermoguard-2jr6.onrender.com`).
2. When prompted, set the secret `GEMINI_API_KEYS` (comma-separated).
3. Pushes to `main` redeploy automatically. Health check: `/api/v1/health`.

The free plan's disk is ephemeral and the service sleeps when idle (first request can take ~1 min).
Ingested readings, acknowledge/dismiss and read states reset on redeploy; attach a Render disk and
point `DB_PATH` at it to keep them.

**Frontend → Firebase Hosting** (project `lakshya-2026-e5b9b`, site `thermoguard`):

```powershell
cd frontend
npm run build
firebase deploy --only hosting:thermoguard
```
