<div align="center">

<img src="./assets/hero-banner.svg" alt="ParkTwin — Smart Parking Finder & What-If Simulator for Jira" width="100%" />

<br />

[![Live Demo](https://img.shields.io/badge/Live%20Demo-smart--parking--finder--theta.vercel.app-0EA5E9?style=for-the-badge&logo=vercel&logoColor=white)](https://smart-parking-finder-theta.vercel.app/)
[![Tests](https://img.shields.io/badge/pytest-42%20passed-22C55E?style=for-the-badge&logo=pytest&logoColor=white)](#-automated-test-suite-4242-passed)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
[![Codegeist](https://img.shields.io/badge/Codegeist%202026-Apps%20for%20Business-2563EB?style=for-the-badge&logo=jira&logoColor=white)](#-core-capabilities-fr-01--fr-17)

**Find every driver a suitable bay, and show in advance when a car park change will make that impossible.**

[Live App](https://smart-parking-finder-theta.vercel.app/) • [Features](#-core-capabilities-fr-01--fr-17) • [Architecture](#-architecture--vercel-services) • [Test Cases](#-automated-test-suite-4242-passed) • [Run Locally](#-running-locally)

</div>

---

## ✨ Why ParkTwin?

ParkTwin is a Jira-style workplace and facilities planning simulator built for **Codegeist 2026 (Apps for Business Teams)**. It pairs a **deterministic Python/FastAPI simulation engine** with a **Next.js 16 + Tailwind CSS + Recharts** workspace — running with **zero external network calls**, **zero physical sensors**, and **zero personal data**.

- **Zero guesswork:** Normal Day vs. Changed Day runs on the exact same random seed so every shortfall delta is reproducible.
- **Zero accessibility compromise:** Accessible bays are strictly protected — standard bays are never offered to permit holders, and accessible reassignments require adjacent near-door pairs.
- **Honest verdicts:** If a proposed fix does not help (or shifts shortfall without fixing the total), ParkTwin explicitly says so.
- **Engine-grounded chat:** Rovo Parking Planner answers from the same engine and matches the Jira What-If panel byte-for-byte — never inventing numbers.

<p align="center">
  <img src="./assets/simulation-demo.svg" alt="Same-seed what-if simulation flow" width="100%" />
</p>

---

## 🚀 Core Capabilities (FR-01 – FR-17)

| Module | Route | Highlights |
| :--- | :--- | :--- |
| **Smart Bay Finder** | `/` | Pick a driver type (`Employee`, `Visitor`, `EV Driver`, `Accessible Permit Holder`) and time (`07:00–20:00`) to highlight the optimal free bay (shortest drive + walk) and route on an accessible SVG map encoded by label, SVG pattern, and colour. |
| **Site Builder & Demand Setup** | `/site-builder` | One-click 60-bay, 4-row sample car park (6 accessible, 8 EV, 6 visitor, 40 standard) or custom 1–6 row layouts; edit bay types, close bays, toggle aisle blocks, entrance, and door; validate unreachable bays before saving versioned layouts (`v1`, `v2`, ...). |
| **Jira Work Items & What-If Panel** | `/work-items` | Create demo item (`FAC-101: Resurface row C on Friday`), compare Normal Day vs. Changed Day on the same seed, inspect shortfalls by bay type & hour, scrub with a 15-minute Time Slider, test physical fixes, replay saved scenarios on original or latest site versions, and post idempotent decision reports with Editor/Viewer RBAC. |
| **Rovo Parking Planner Chat** | Header → Rovo Chat | Plain-language engine-grounded assistant that asks for missing rows/dates, rejects unknown rows/past dates with zero invented numbers, checks shortfalls, tests fixes, and matches the Jira panel byte-for-byte. |

---

## 🏗 Architecture & Vercel Services

ParkTwin deploys as a single Vercel project using [Vercel Services](https://vercel.com/docs/services) configured in [`vercel.json`](./vercel.json):

<p align="center">
  <img src="./assets/architecture-flow.svg" alt="ParkTwin Vercel Services architecture flow" width="100%" />
</p>

| Service | Root | Framework | Public Route | Entrypoint |
| :--- | :--- | :--- | :--- | :--- |
| `frontend` | `frontend/` | `nextjs` | `/(.*)` | Next.js App Router |
| `backend` | `backend/` | `fastapi` | `/api/(.*)` | `app.main:app` |

### Key API Endpoints

| Prefix | Endpoints | Purpose |
| :--- | :--- | :--- |
| `/api/health` | `GET /api/health` | Liveness check (`simulation_only: true`) |
| `/api/site` | `GET`, `POST`, `DELETE`, `POST /sample`, `PUT /demand`, `GET /versions/{version}` | Versioned site layouts, validation, and demand config |
| `/api` | `POST /find-bay`, `POST /what-if`, `POST /test-fix`, `POST /report-preview` | Deterministic bay finder, same-seed what-if engine, fix verdicts, report preview |
| `/api/work-items` | `GET`, `POST`, `POST /demo`, `GET /{id}`, `POST /{id}/comments` | Jira-mocked work items and idempotent decision report comments |
| `/api/scenarios` | `GET`, `POST`, `GET /{id}/replay`, `DELETE /{id}` | Save and replay scenarios against original or latest site versions |
| `/api/rovo` | `POST /chat`, `DELETE /sessions/{session_id}` | Engine-grounded Rovo planner conversation and session reset |

---

## 🧪 Automated Test Suite (42/42 Passed)

Latest run verified with `pytest backend/tests -v` on Python 3.12.10:

```text
collected 42 items
======================== 42 passed, 1 warning in 3.54s ========================
```

| Test Module | Count | What It Verifies |
| :--- | :---: | :--- |
| `test_analysis_and_report.py` | 8 | Same-seed what-if comparisons, past-date rejection, fix constraints (EV/accessible), honest verdicts, report traceability |
| `test_api.py` | 6 | Site lifecycle & versioning, Editor/Viewer RBAC, idempotent comments, 422 validation, scenario replay, Rovo/panel parity |
| `test_review_fixes.py` | 9 | Word-boundary EV parsing, multi-row Rovo clauses, stale-state resilience, fail-closed auth, duplicate bay validation, snapshots |
| `test_routing_and_site.py` | 7 | Sample counts, missing entrance/door blocking, aisle-block reachability, deterministic routes, custom rows, demand share rules |
| `test_rovo.py` | 6 | Date-phrase parsing, missing-date clarification, unknown-row & past-date zero-number safety, invalid-site handling, bay finding |
| `test_simulator_and_finder.py` | 6 | Determinism, visitor-day row C behavior, accessible bay protection, departure-before-arrival order, all-rows-closed safety, `<5s` scale |

<details>
<summary><b>📋 View All 42 Test Cases</b></summary>

<br />

#### `backend/tests/test_analysis_and_report.py` (8)
| # | Test Function | Status |
| :---: | :--- | :---: |
| 1 | `test_what_if_rejects_past_date` | ✅ PASSED |
| 2 | `test_what_if_compares_normal_and_changed_on_same_seed` | ✅ PASSED |
| 3 | `test_fix_rejects_standard_to_ev_reassignment` | ✅ PASSED |
| 4 | `test_fix_accessible_reassignment_requires_near_door_adjacent_pairs` | ✅ PASSED |
| 5 | `test_fix_accessible_reassignment_pairs_two_standard_bays_in_row_a_or_b` | ✅ PASSED |
| 6 | `test_overflow_fix_reduces_shortfall_and_reports_honestly` | ✅ PASSED |
| 7 | `test_fix_that_does_not_help_says_so_explicitly` | ✅ PASSED |
| 8 | `test_decision_report_contains_required_traceability_and_stable_key` | ✅ PASSED |

#### `backend/tests/test_api.py` (6)
| # | Test Function | Status |
| :---: | :--- | :---: |
| 9 | `test_clean_site_empty_then_load_sample_version_increment_and_delete` | ✅ PASSED |
| 10 | `test_viewer_role_blocked_from_mutations_and_posting` | ✅ PASSED |
| 11 | `test_demo_work_item_what_if_and_idempotent_comment_post` | ✅ PASSED |
| 12 | `test_past_date_and_invalid_demand_shares_rejected_with_422` | ✅ PASSED |
| 13 | `test_saved_scenario_replays_original_site_version` | ✅ PASSED |
| 14 | `test_rovo_api_parity_with_what_if_panel` | ✅ PASSED |

#### `backend/tests/test_review_fixes.py` (9)
| # | Test Function | Status |
| :---: | :--- | :---: |
| 15 | `test_important_1_rovo_ev_word_boundary_no_collision` | ✅ PASSED |
| 16 | `test_important_2_rovo_multi_row_and_clause_parsing` | ✅ PASSED |
| 17 | `test_important_3_rovo_explicit_count_did_it_help_and_stale_state_no_crash` | ✅ PASSED |
| 18 | `test_important_5_report_preview_and_post_respect_site_version` | ✅ PASSED |
| 19 | `test_important_8_require_editor_fails_closed_and_handles_uppercase_viewer` | ✅ PASSED |
| 20 | `test_important_10_fix_verdict_accurate_when_target_drops_but_total_unchanged` | ✅ PASSED |
| 21 | `test_important_11_validation_rejects_unknown_rows_and_duplicate_bay_ids` | ✅ PASSED |
| 22 | `test_realism_snapshots_include_by_type_utilization_and_route_steps` | ✅ PASSED |
| 23 | `test_minor_polish_case_insensitive_aisle_block_effective_count_and_rovo_time` | ✅ PASSED |

#### `backend/tests/test_routing_and_site.py` (7)
| # | Test Function | Status |
| :---: | :--- | :---: |
| 24 | `test_sample_site_counts_and_validity` | ✅ PASSED |
| 25 | `test_missing_entrance_or_door_blocks_validation` | ✅ PASSED |
| 26 | `test_blocked_aisle_flags_exact_unreachable_bays` | ✅ PASSED |
| 27 | `test_routes_prefer_closer_bays_deterministically` | ✅ PASSED |
| 28 | `test_blank_custom_site_supports_custom_rows` | ✅ PASSED |
| 29 | `test_demand_settings_rejects_shares_over_100` | ✅ PASSED |
| 30 | `test_default_visitor_day_demand_is_valid` | ✅ PASSED |

#### `backend/tests/test_rovo.py` (6)
| # | Test Function | Status |
| :---: | :--- | :---: |
| 31 | `test_resolve_date_phrase_weekdays_and_iso` | ✅ PASSED |
| 32 | `test_rovo_asks_for_missing_date_then_matches_panel_exactly` | ✅ PASSED |
| 33 | `test_rovo_unknown_row_lists_valid_rows_with_zero_numbers` | ✅ PASSED |
| 34 | `test_rovo_past_date_rejected_with_zero_numbers` | ✅ PASSED |
| 35 | `test_rovo_invalid_site_reports_error_with_zero_numbers` | ✅ PASSED |
| 36 | `test_rovo_can_find_bay_for_driver` | ✅ PASSED |

#### `backend/tests/test_simulator_and_finder.py` (6)
| # | Test Function | Status |
| :---: | :--- | :---: |
| 37 | `test_determinism_same_seed_gives_identical_results` | ✅ PASSED |
| 38 | `test_sample_visitor_day_normal_vs_row_c_closure_behavior` | ✅ PASSED |
| 39 | `test_permit_holder_never_offered_standard_bay` | ✅ PASSED |
| 40 | `test_departures_processed_before_arrivals_and_finder_exact_minute` | ✅ PASSED |
| 41 | `test_all_rows_closed_does_not_crash_or_divide_by_zero` | ✅ PASSED |
| 42 | `test_scalability_60_bays_150_drivers_under_5_seconds` | ✅ PASSED |

</details>

---

## 💻 Running Locally

### Option A: Vercel CLI (both services on one origin — recommended)
```powershell
vercel dev
```

### Option B: Separate dev servers

**1. Backend (FastAPI on port 8000)**
```powershell
cd backend
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```
API docs: `http://127.0.0.1:8000/docs`

**2. Frontend (Next.js on port 3000)**

Create `frontend/.env.local`:
```env
NEXT_PUBLIC_API_URL=http://127.0.0.1:8000
```
Then run:
```powershell
cd frontend
npm.cmd run dev
```
Open `http://localhost:3000` in your browser.

### 3. Run Automated Tests & Checks
```powershell
# Backend tests (42/42)
$env:PYTHONPATH="backend"
.\backend\.venv\Scripts\python.exe -m pytest backend\tests -v

# Frontend type-check & lint
cd frontend
npx.cmd tsc --noEmit
npm.cmd run lint
```

---

## ⚙️ Environment Variables

| Variable | Scope | Default | Description |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | Backend | `sqlite:///./parktwin.db` | Database connection URL. Use `sqlite:////tmp/parktwin.db` for ephemeral serverless runs or Postgres for persistence. |
| `APP_NAME` | Backend | `ParkTwin API` | FastAPI OpenAPI title. |
| `CORS_ORIGINS` | Backend | Localhost ports `3000`, `3001`, `3010` | JSON array of allowed origins (e.g. `["https://smart-parking-finder-theta.vercel.app"]`). |
| `NEXT_PUBLIC_API_URL` | Frontend | `""` (relative `/api/...`) | Leave **unset** on Vercel & `vercel dev`. Set to `http://127.0.0.1:8000` only for separate local servers. |

---

## 🛡️ Trust & Safety Principles

- All availability, routes, and shortfalls are **simulated estimates under stated assumptions** (never live sensor data).
- ParkTwin does not book spaces, guide real drivers, track vehicles, or store personal data.
- Human review is required before posting any decision report; ParkTwin never alters physical bays.
