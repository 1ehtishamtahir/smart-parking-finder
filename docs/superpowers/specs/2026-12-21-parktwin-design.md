# ParkTwin (Smart Parking Finder) — Design Specification

**Date:** 2026-12-21  
**Target:** Codegeist 2026 — Apps for Business Teams (Standalone Jira-Mocked Web App)  
**Source:** Product Requirements Document (PRD): ParkTwin v1.0

---

## 1. Intent & Why

Car park changes (resurfacing a row, holding an event, installing EV chargers, hosting a visitor day) are usually approved based on raw bay totals ("closing 15 of 60 bays leaves 45 free"). Totals hide two failures: **bay-type mismatches** (accessible, EV, and visitor bays run out while standard bays sit empty) and **timing overlaps** (arrivals cluster during peak hours). Decisions also happen in chat or heads rather than on the Jira work item requesting the change.

**ParkTwin** solves this with a deterministic car park simulator and smart bay finder embedded inside a Jira-style workspace:
1. Pick a driver type and time of day to find the best compatible free bay, see the highlighted drive + walk route on the car park map, and read a one-line explanation.
2. Run a what-if comparison (Normal Day vs. Changed Day on the exact same random seed) from a Jira work item to see shortfall by bay type and hour before approving a change.
3. Optionally test a fix (temporary overflow or bay reassignment) and see honestly whether it helps.
4. Preview and post one idempotent, traceable decision report (with assumptions, site version, and seed) directly onto the Jira work item, or query the same simulation engine via a Rovo Parking Planner chat.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals (FR-01 through FR-17)
- **Must Have (FR-01 – FR-13):**
  - 1-click load of a 60-bay, 4-row sample site (6 accessible, 8 EV, 6 visitor, 40 standard).
  - Visual Site Builder: edit bay types, close bays, toggle aisle obstructions / entrance / building door, validate missing or unreachable elements before saving, save with incrementing version number, delete saved site.
  - Demand Settings: total drivers, arrival peak, length of stay, visitor/EV/permit shares, random seed — explicitly labelled as assumptions.
  - Deterministic minute-by-minute 1-day simulation counting every driver as parked or unserved (same inputs + seed = identical results, <5s target for 60 bays / 150 drivers).
  - Smart Bay Finder: compatible free bays only, shortest `drive + walk` first, map highlights bay + route, one-line explanation, explicit message + reason when no suitable bay is free.
  - What-If Shortfall Analysis: side-by-side Normal vs. Changed day using the same seed, shortfall matrix by bay type and hour, unserved count, peak occupancy and time, prominent Accessibility First alert when permit holders are unserved.
  - Jira Work Item Panel & Report: choose closed rows and date (reject past dates), preview report with assumptions/seed/version, post once (idempotent, no duplicates), permission check (only editors can post), 1-click Create Demo Work Item.
- **Should Have (FR-14 – FR-17):**
  - Fix Testing (FR-14): test temporary overflow bays or reassigning suitable standard bays to the short type; re-simulate on the same seed; state clearly if the fix does not help.
  - Time Slider (FR-15): scrub through the simulated day (07:00–20:00) on the car park map showing occupied and free bays using text labels + SVG patterns (never colour alone).
  - Rovo Parking Planner Chat (FR-16): plain-language Q&A backed strictly by the same simulation engine; asks for missing row or date; lists valid rows for unknown rows; reports errors with zero numbers; answers "Did the fix help?".
  - Saved Scenarios (FR-17): save, list, reopen, and re-run scenarios from SQLite.

### Non-Goals (Out of Scope)
- Booking or reserving parking spaces.
- Live sensors, cameras, licence plate reading, GPS, or real-driver guidance.
- Payments, fines, Confluence export, multi-site management, Marketplace listing.
- Calibration against real occupancy counts (FR-18 — Future).
- External network calls of any kind at runtime (no external map tiles, no external fonts, no external LLM APIs).

### Anti-Goals (Failure Modes to Strictly Prevent)
- **Never** recommend a standard, EV, or visitor bay as an accessible bay for a permit holder.
- **Never** let a failed or blocked simulation look like "0 shortfall" (failed runs must render an explicit error state with no metric cards).
- **Never** post duplicate comments when clicking Post Report multiple times.
- **Never** allow a read-only user to mutate the site or post a report (enforced server-side and in UI).
- **Never** allow the Rovo agent to invent or approximate numbers outside engine results.
- **Never** present simulated outputs or assumed demand as real/live data.

---

## 3. Architectural Approaches Considered

| Approach | Description | Trade-offs |
| :--- | :--- | :--- |
| **Approach A: Pure TypeScript + React (Vite) SPA in `parktwin/`** | All simulation logic in client-side TypeScript, persisted in browser `localStorage`, placed in a new subfolder alongside the existing repo code. | Single command to run, Forge-ready TypeScript engine, zero backend server; however, state is browser-local only and leaves an unused older app in the root. |
| **Approach B: Replace existing Next.js + FastAPI + SQLite app *(Selected)*** | Replace the unrelated San Francisco parking reservation code in `backend/` and `frontend/` with ParkTwin. Pure Python deterministic simulation engine in `backend/app/engine/`, FastAPI REST API + SQLite persistence, and Next.js 16 + React 19 + Tailwind CSS 4 + Recharts UI. | Reuses the already-configured Python 3.12 venv, FastAPI/SQLAlchemy/Pytest stack, and Next.js/Tailwind/Recharts frontend; provides real SQLite persistence across sessions and clean API-enforced permission & idempotency rules; requires running two local processes (`uvicorn` + `next dev`). |

**Decision:** User selected **Approach B** (replace `backend/` and `frontend/` in this workspace).

---

## 4. Technical Design

### 4.1 High-Level Architecture

```
frontend/ (Next.js 16, React 19, Tailwind CSS 4, Recharts, lucide-react)
  ├── Jira-style App Shell (Topbar: Apps -> ParkTwin, Work Items, Rovo Chat toggle, Role Switcher)
  ├── /                -> Smart Bay Finder + Interactive SVG Car Park Map + Time Slider
  ├── /site-builder    -> Site Builder (1-click Sample Site, Bay Editor, Validation, Versioning, Delete)
  ├── /work-items      -> Simulated Jira Work Item List + 1-click Demo Work Item + Embedded ParkTwin Panel
  │     ├── What-If Runner (Closed Rows + Date + Demand Assumptions)
  │     ├── Normal vs. Changed Shortfall Matrix & Hourly Chart
  │     ├── Day Map with Time Slider (Pattern + Label + Colour)
  │     ├── Fix Tester (Overflow Bays / Reassign Standard Bays)
  │     ├── Report Preview + Idempotent Post-to-Comment
  │     └── Saved Scenarios Drawer
  └── RovoChatDrawer   -> Persistent slide-over Parking Planner chat connected to POST /api/rovo/chat

backend/ (FastAPI, SQLAlchemy 2, SQLite WAL, Pytest)
  ├── app/engine/      -> Pure, stateless, deterministic Python modules (zero DB / HTTP dependencies)
  │     ├── models.py        (Pydantic/dataclass domain types for Site, Bay, Demand, SimResult, Fix)
  │     ├── sample_site.py   (60-bay 4-row MVP sample site + Visitor Day default demand)
  │     ├── routing.py       (Grid coordinates, BFS reachability validation, drive + walk path & distance)
  │     ├── simulator.py     (Deterministic minute-by-minute 1-day engine using local random.Random(seed))
  │     ├── finder.py        (Smart Bay Finder at any minute with strict compatibility & 1-line explanation)
  │     ├── analysis.py      (Normal vs. Changed What-If comparison, shortfall matrix, Fix Testing)
  │     ├── report.py        (Deterministic Markdown/structured decision report + idempotency hash)
  │     └── rovo.py          (Rule-grounded Parking Planner parser + stateful slot prompt + engine dispatch)
  ├── app/db/          -> SQLAlchemy models & SQLite storage (parktwin.db)
  │     ├── SiteVersion      (id, version, name, layout_json, default_demand_json, created_at, is_active)
  │     ├── WorkItem         (id, key e.g. FAC-101, title, description, status, default_rows_json, target_date, created_at)
  │     ├── WorkItemComment  (id, work_item_id, idempotency_key UNIQUE, author_role, body_markdown, metadata_json, created_at)
  │     ├── SavedScenario    (id, name, work_item_id, site_version, closed_rows_json, target_date, demand_json, fix_json, created_at)
  │     └── RovoSession      (id, state_json, updated_at)
  └── app/routers/     -> REST API with role-header permission check (X-ParkTwin-Role: editor | viewer)
```

### 4.2 Car Park Grid, Sample Site & Reachability Model

- **Layout Geometry & "Build My Own" *(Builder Call)*:**
  - The car park supports `1..6` rows (default `4`: `A`, `B`, `C`, `D`; customizable short labels such as `A`–`F` or `North`/`South`) and `5..20` bays per row (default `15`, IDs like `A01`..`A15`).
  - "Load Sample Site" creates the 4×15 (60-bay) preset in 1 click. "Build My Own" starts from a blank configurable grid (default 4×15 all-standard, with row count/name and bays-per-row controls) where users paint bay types, close bays, toggle aisle obstructions, and place/remove the Entrance and Building Door.
  - Between/alongside rows are horizontal **driving aisles** connected to a vertical **main entry spine** on the left (west) edge (`col = 0`).
  - **Entrance** (`entrance: { row_index, col }` or `null`): sits on the west main spine (default: aligned with Row A aisle).
  - **Building Door** (`building_door: { row_index, col }` or `null`): sits on the north/west pedestrian edge near Bay `A01` (default: above `A01`).
  - **Blocked Aisles** (`blocked_aisles: list[{ row: str, col: int }]`): optional lane obstructions editable in Site Builder so testers can trigger and verify unreachable-bay detection.
- **Validation Rules (Module 2, Journey B):**
  - Before saving or simulating:
    1. `entrance` must be present — else block with `"Missing entrance: add an entrance before saving or running a simulation."`
    2. `building_door` must be present — else block with `"Missing building door: add a building door before saving or running a simulation."`
    3. BFS from `entrance` across unblocked driving spine + row aisles must reach every non-closed bay — any open bay behind a blocked aisle cell is flagged by exact bay ID (e.g. `["C08", "C09", ...]`), blocking save/run until resolved or closed.
    4. At least 1 non-closed bay must exist.
- **Drive + Walk Distance & Route:**
  - Each grid cell step = `3 meters` (configurable constant).
  - **Drive distance:** shortest drivable BFS path length (in meters) from `entrance` along the main spine and row aisle to the cell directly adjacent to the bay.
  - **Walk distance:** Manhattan pedestrian path length (in meters) from the bay along the pedestrian walkway to `building_door`.
  - **Total cost:** `drive_distance + walk_distance`. Tie-breaker: shorter `walk_distance`, then lexicographical `bay_id`.
  - Returns exact coordinate polylines (`drive_path`, `walk_path`) rendered directly on the SVG car park map.
- **MVP Sample Site (60 Bays, 4 Rows, FR-01):**
  - Total: **60 bays** across Rows `A`, `B`, `C`, `D` (15 bays each).
  - Bay distribution:
    - **6 Accessible (`accessible`):** `A01, A02, A03, A04, C01, C02` (4 in Row A, 2 in Row C)
    - **8 EV (`ev`):** `B01, B02, B03, C03, C04, C05, C06, C07` (3 in Row B, 5 in Row C)
    - **6 Visitor (`visitor`):** `A05, A06, C08, C09, C10, C11` (2 in Row A, 4 in Row C)
    - **40 Standard (`standard`):** `A07–A15` (9), `B04–B15` (12), `C12–C15` (4), `D01–D15` (15)
  - **Why this distribution matters:** Every bay type still has open bays outside Row C (`4 accessible, 3 EV, 2 visitor, 36 standard`). Thus closing Row C does **not** trivially zero out any type — shortfalls emerge specifically from overlapping arrivals during peak hours, fulfilling PRD Section 11 (*"Set demand so the answer is not simple subtraction, and show only what the engine produces"*).

### 4.3 Demand Settings & Deterministic Simulation Engine

- **Default "Visitor Day" Demand (Assumptions) *(Builder Call — tuned for realistic turnover)*:**
  - `total_drivers`: `80`
  - `arrival_peak_hour`: `9.5` (09:30)
  - `arrival_spread_minutes`: `150` (arrivals spread across 07:30–15:30 with a morning peak)
  - `mean_stay_minutes`: `180` (base length of stay; deterministically scaled by driver type so visitors have shorter meeting stays ~`0.55×` base [~90–110 min], EV drivers stay ~`0.85×` base [~150 min], and employees/permit holders stay ~`1.0×` base [~180 min] with bounded deterministic variance)
  - `visitor_share`: `12%` (~10 visitors across the day)
  - `ev_share`: `15%` (~12 EV drivers across the day)
  - `permit_share`: `9%` (~7 permit holders across the day)
  - `employee_share`: `64%` (derived remainder = `100 - visitor - ev - permit`)
  - `seed`: `2026`
  - **Behavioral invariant verified by unit tests:** On the 60-bay sample site with default Visitor Day demand and `seed=2026`, the Normal Day runs with `0` (or near-zero) shortfall and a visitor searching at `09:00` finds a free visitor bay; closing Row C causes non-trivial peak-hour shortfalls across multiple bay types (not simple subtraction) and leaves later visitor/EV/accessible searches affected during overlapping hours.
- **Demand Settings Ownership & Rovo Parity *(Builder Call)*:**
  - The active site persists `default_demand_json` (editable in Site Builder by Editors; saving demand updates `default_demand_json` without mutating layout `site_version`, while layout edits increment `site_version`).
  - In Smart Bay Finder and the Jira Work Item What-If panel, **both Editors and Viewers** can adjust demand settings ephemerally to explore scenarios (without writing to the database).
  - Rovo Chat uses the active site's saved `default_demand_json` by default, and accepts an optional `demand_override` from the currently open Work Item panel so Rovo and the panel always execute the exact same inputs and produce identical numbers.
- **Compatibility Matrix (Strict):**
  - `permit_holder` -> `accessible` ONLY (never standard/EV/visitor).
  - `ev` -> `ev` ONLY.
  - `visitor` -> `visitor` ONLY.
  - `employee` -> `standard` ONLY.
- **Minute-by-Minute Loop (`07:00` = minute 420 through `20:00` = minute 1200):**
  1. Generate `total_drivers` driver arrival events using `rng = random.Random(seed)` strictly from demand settings (independent of layout/closures). Each driver gets `(driver_id, driver_type, arrival_minute, departure_minute)`.
  2. For each minute `t` from `420` to `1200`:
     - **Step A (Departures first):** Free all bays occupied by drivers with `departure_minute == t`.
     - **Step B (Arrivals second):** For each driver arriving at `t` (in deterministic `driver_id` order):
       - Find all reachable, non-closed, currently free bays compatible with `driver.driver_type`.
       - If any exist: pick the bay minimizing `(drive_distance + walk_distance, walk_distance, bay_id)` and mark occupied until `departure_minute`.
       - Else: mark driver `unserved` and increment `shortfall[driver_type][hour]`.
     - Record occupancy snapshot every 15 minutes (and support exact-minute query for Smart Bay Finder by tracking bay occupation intervals `[arrival, departure)`).
  3. **Determinism Guarantee:** No wall-clock randomness, no set-iteration order dependence, no global RNG. Same `(layout, demand, seed)` always produces byte-for-byte identical outputs.

### 4.4 Smart Bay Finder (Module 1)

- Inputs: `driver_type` (`employee | visitor | ev | permit_holder`), `time_minute` (`420..1200`, e.g., `09:30`), optional `closed_rows` (to show how a change affects a specific driver's search, matching Journey A and MVP Demo Scenario step 5!).
- Runs simulation with active site + demand + optional closures, inspects exact bay occupancy at `time_minute` (after departures at `time_minute` are processed).
- Outputs:
  - `found: true`: `bay_id`, `row`, `bay_type`, `drive_distance_m`, `walk_distance_m`, `total_distance_m`, `drive_path`, `walk_path`, `explanation` (one-line plain English, e.g., `"Bay A05 (Visitor) — shortest total distance (33m drive + 15m walk = 48m); 4 of 6 visitor bays free at 09:00."`), plus snapshot of all bays at `time_minute`.
  - `found: false`: `reason` (e.g., `"No compatible accessible bay is free at 09:30 — 2 accessible bays are closed in Row C and all 4 open accessible bays are occupied. Standard bays are never offered as accessible bays."`), plus snapshot showing occupied/closed bays.

### 4.5 What-If Shortfall Analysis & Fix Testing (Module 5)

- **Date validation:** `target_date` must be `>= today` (local server date); past dates return HTTP `422` with `"Target date cannot be in the past."`
- **Comparison:** Runs `simulate(site, demand, closed_rows=[])` (Baseline) and `simulate(site, demand, closed_rows=requested_rows)` (Changed) using the **same seed**.
- **Outputs:**
  - `baseline` summary & hourly occupancy
  - `changed` summary & hourly occupancy
  - `deltas`: added unserved drivers total and per bay type, peak occupancy comparison
  - `shortfall_by_type_and_hour`: table for hours `07:00`..`19:00` across `accessible`, `ev`, `visitor`, `standard`
  - `accessibility_alert`: prominent flag + count whenever `changed.unserved_by_type["accessible"] > 0`
- **Fix Testing (FR-14) *(Builder Call — physical suitability & Accessibility First)*:**
  - Fix types:
    1. `overflow_bays`: `{ type: "overflow_bays", target_bay_type: "visitor"|"ev"|"accessible"|"standard", count: int (1..20) }` — adds temporary overflow bays:
       - `standard` / `visitor`: placed in a perimeter overflow zone (explicitly longer drive/walk distance).
       - `ev`: placed in overflow zone and explicitly flagged `"Requires temporary mobile EV chargers"`.
       - `accessible`: placed in a dedicated near-door temporary accessible drop-off zone (capped at max 4 bays) and flagged `"Requires compliant accessible width and signage"` — never placed at a far perimeter.
    2. `reassign_bays`: `{ type: "reassign_bays", target_bay_type: "visitor"|"accessible", count: int (1..15) }` — temporarily converts suitable open `standard` bays (never takes bays from `accessible`, `ev`, or `visitor`):
       - `visitor`: converts 1 open `standard` bay -> 1 temporary `visitor` bay (nearest to building door).
       - `accessible`: requires **2 adjacent near-door open `standard` bays** (Rows A/B only) to create **1 temporary compliant-width accessible bay**, flagged `"Requires temporary accessible signage and double-width bay marking"`. If insufficient adjacent near-door standard pairs exist, the fix cannot be applied and honestly reports why.
       - `ev`: **rejected as physically unsuitable** (`"Standard bays lack EV charging hardware; test temporary mobile EV overflow bays instead."`).
  - Re-runs simulation with fix applied on the same seed.
  - Evaluates effectiveness:
    - `unserved_before`, `unserved_after`, `unserved_reduced`
    - `target_shortfall_before`, `target_shortfall_after`
    - `side_effect_standard_shortfall_delta` (surfaces if reassigning standard bays caused employees to run short!)
    - `helped: bool` (`unserved_after < unserved_before` and `target_shortfall_after < target_shortfall_before`)
    - `verdict`: clear human-readable sentence — if `not helped` (or shortfall remains), explicitly states that the fix did not resolve the shortfall and why.

### 4.6 Jira Work Item Panel, Permissions & Idempotent Reporting (Module 6)

- **Permission Enforcement (NFR Security):**
  - UI header includes a clear Jira Role toggle: **Facilities Manager (Editor)** vs. **Viewer (Read-Only)**.
  - Frontend sends `X-ParkTwin-Role: editor` or `X-ParkTwin-Role: viewer` on every request.
  - Backend enforces `require_editor` on `POST/PUT/DELETE /api/site`, `POST /api/work-items`, `POST /api/work-items/{id}/comments`, and `POST /api/scenarios`. Read-only users get HTTP `403 Forbidden` and zero database writes, and UI clearly disables/explains edit & post actions.
- **Idempotent Comment Posting (FR-12, NFR Reliability):**
  - Each report preview computes a deterministic `idempotency_key` (SHA-256 of `work_item_id | site_version | sorted(closed_rows) | target_date | canonical_demand_json | canonical_fix_json`).
  - `WorkItemComment.idempotency_key` has a SQLite `UNIQUE` constraint.
  - Posting the same scenario a second time returns HTTP `200` with `{ created: false, duplicate_prevented: true, comment: existing_comment }` — **never creates a second comment**.
  - Report text explicitly includes:
    - Header: `"ParkTwin Simulation Report (Estimated — Not Live Data)"`
    - Traceability block: Site Version (`vN`), Scenario Date, Closed Rows, Seed, Demand Assumptions (drivers, peak, stay, shares — labelled as *Assumed*)
    - Results table: Normal Day vs. Changed Day (Parked, Unserved, Peak Occupancy & Time)
    - Shortfall breakdown by bay type & hour
    - Prominent **Accessibility Warning** if permit holders are unserved
    - Tested Fix summary & honest verdict (if tested)
    - Disclaimer: *"All figures are simulated estimates under stated assumptions. Human review required; ParkTwin does not modify physical bays."*
- **Demo Work Item (FR-13):**
  - `POST /api/work-items/demo` creates `"FAC-101: Resurface row C on Friday"` (or returns existing `FAC-101` if already present, pre-configured with next upcoming Friday's date and `closed_rows=["C"]`).
- **Saved Scenario Replay Semantics *(Builder Call)*:**
  - Each `SavedScenario` records the `site_version` it was saved against. Reopening a saved scenario replays against that exact historical `SiteVersion` row (showing a badge if a newer site version exists, plus a 1-click *"Re-run on current site vN"* action).
  - Historical scenarios whose saved `target_date` has since passed may still be viewed/replayed as read-only records, while posting new comments or creating new runs with a past date remains blocked (`HTTP 422`).

### 4.7 Rovo Parking Planner Agent (Module 7, FR-16)

- Endpoint: `POST /api/rovo/chat` with `{ session_id, message }`.
- Stateful session tracks `{ pending_closed_rows, pending_target_date, last_what_if, last_fix }`.
- Supported intents (deterministic parser, zero external calls):
  1. **What-if closure query** (e.g., `"What happens if we close row C on Friday?"` or `"What happens if we close row C?"`):
     - Validates row names against the active site's actual rows. If any row is unknown (e.g. `Row Z`), replies listing valid rows (`A, B, C, D`) with zero numbers.
     - If row is missing, asks which row(s) to close (listing valid rows).
     - If date is missing, stores `pending_closed_rows` and asks for the date (accepts weekday names like `"Friday"`, `"tomorrow"`, or `YYYY-MM-DD`).
     - Rejects past dates cleanly with zero numbers.
     - Once both row(s) and valid future date are present, calls the **exact same `run_what_if` engine function** used by the Jira panel, stores `last_what_if`, and quotes only the engine's shortfall, affected hours, peak occupancy, accessibility warning, site version, demand assumptions, and seed.
  2. **Follow-up bay-type query** (`"Which bay type runs short?"`): quotes `shortfall_by_type` and peak shortfall hours directly from `last_what_if` (or prompts to run a scenario first).
  3. **Fix query** (`"Is there a fix?"` / `"Did the fix help?"` / `"Test 4 overflow visitor bays"`): runs the **exact same `test_fix` engine function** (auto-selecting a targeted fix for the worst shortfall bay type — prioritizing `accessible` first — if the user asks generally `"is there a fix?"`, or using their specified fix parameters) and quotes the engine's before/after numbers and honest verdict.
  4. **Bay finder query** (`"Find a bay for a visitor at 09:30"`): calls the exact same `find_best_bay` function and quotes the bay, route distance, and explanation.
  5. **Engine error path**: if no active site exists or the site fails validation (e.g., missing entrance/door), reports the exact error message and outputs **no numbers**.

### 4.8 Privacy, Security & Clean States (Section 9 & 10)

- **Zero personal data:** No user names, emails, licence plates, or GPS/location tracking are collected or stored anywhere (removing the old auth/users tables completely).
- **Zero external network calls:** Remove Leaflet/OpenStreetMap and Google Fonts (`next/font/google`); render pure SVG car park maps and system sans-serif typography.
- **Delete saved site *(Builder Call)*:** `DELETE /api/site` clears all `SiteVersion` and `SavedScenario` records so the app returns to its clean empty state (where 1-click "Load Sample Site" or "Build My Own" is offered). Existing `WorkItem`s and already-posted `WorkItemComment`s are preserved as the Jira decision audit trail; attempting a new run while no site exists shows a clear `"No site configured"` empty state rather than a zero-shortfall result.
- **Accessible Map Legend & Patterns:** Every bay type has a distinct text label (`STD`, `ACC`, `EV`, `VIS`, `CLS`), SVG pattern overlay (diagonal stripes, dot grid, crosshatch, chevron), and high-contrast colour fill; occupied bays display a distinct occupied indicator (`OCC` / vehicle silhouette).
- **Required UI States:** Every page/panel renders explicit **Loading**, **Empty** (no site loaded), and **Error** (network error, validation failure, blocked run, past date, read-only permission) states.

---

## 5. What Is Left to the Builder

- Exact component decomposition and Tailwind utility classes inside `frontend/src/`.
- Exact SVG layout dimensions, viewBox scaling, and animation polish (respecting `prefers-reduced-motion`).
- Exact Recharts chart styling for hourly occupancy and shortfall comparisons.
- Exact phrasing of helper hints and button microcopy (while preserving all required PRD disclaimers, simulation badges, and error messages).
- Complete Pytest unit + API + edge-case test suite covering all FR-01–FR-17, determinism, accessibility protection, unreachable bay detection, past-date rejection, idempotency, permission enforcement, and Rovo-to-panel numeric parity.
