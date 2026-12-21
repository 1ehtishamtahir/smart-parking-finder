# ParkTwin (Smart Parking Finder for Jira)

**Find every driver a suitable bay, and show in advance when a car park change will make that impossible.**

ParkTwin is a standalone Jira-mocked workplace and facilities planning simulator built for **Codegeist 2026 (Apps for Business Teams)**. It pairs a deterministic Python/FastAPI simulation engine and SQLite persistence with a Next.js + Tailwind CSS + Recharts Jira-style workspace — running locally with **zero external network calls**, **zero sensors**, and **zero personal data**.

## Core Capabilities (FR-01 – FR-17)
- **Smart Bay Finder (`/`)**: Pick a driver type (`Employee`, `Visitor`, `EV Driver`, `Accessible Permit Holder`) and time of day (`07:00–20:00`) to highlight the best compatible free bay (shortest drive + walk) and route on an accessible SVG map (encoded by label, SVG pattern, and colour), with a one-line explanation or explicit reason when none is free. Accessible bays are strictly protected — standard bays are never offered as accessible bays.
- **Site Builder & Demand Setup (`/site-builder`)**: Load the 60-bay, 4-row sample car park (6 accessible, 8 EV, 6 visitor, 40 standard) in one click or build a custom 1–6 row layout; edit bay types, close bays, toggle aisle blocks, entrance, and building door; validate missing or unreachable bays before saving versioned layouts (`v1`, `v2`, ...); configure assumed demand and random seed; or delete the saved site cleanly.
- **Jira Work Items & What-If Panel (`/work-items`)**: Create the demo work item (`FAC-101: Resurface row C on Friday`) in one click, compare Normal Day vs. Changed Day on the exact same seed, inspect shortfall by bay type and hour, scrub through the day with a 15-minute Time Slider, test physical fixes (temporary overflow bays or suitable standard bay reassignment) with honest verdicts, save/reopen versioned scenarios, and preview/post one idempotent decision report (with Editor vs. Read-Only Viewer permission enforcement).
- **Rovo Parking Planner Chat (Header → Rovo Chat)**: Engine-grounded plain-language planner that prompts for missing rows/dates, lists valid rows for unknown inputs with zero invented numbers, checks which bay type runs short, tests fixes, and matches the Jira panel byte-for-byte.

## Running Locally

### 1. Backend (FastAPI on port 8000)
```powershell
cd backend
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```
API docs: `http://127.0.0.1:8000/docs`

### 2. Frontend (Next.js on port 3000)
```powershell
cd frontend
npm.cmd run dev
```
Open `http://localhost:3000` in your browser.

### 3. Running Automated Tests
```powershell
$env:PYTHONPATH="backend"
.\backend\.venv\Scripts\python.exe -m pytest backend\tests -v
```

## Trust & Safety Principles
- All availability, routes, and shortfalls are **simulated estimates under stated assumptions** (never live sensor data).
- ParkTwin does not book spaces, guide real drivers, track vehicles, or store personal data.
- Human review is required before posting any decision report; ParkTwin never alters physical bays.
