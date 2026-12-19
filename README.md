# Smart Parking Finder

**Find. Reserve. Park. Without the circling.**

A real-time parking discovery, smart recommendation, reservation, and operator management web app built with **Next.js (TypeScript + Tailwind CSS + Leaflet)** and **FastAPI (Python + SQLite + In-Memory Realtime Store + WebSockets)** — running natively with zero Docker dependencies.

## Key Features
- **Live Interactive Map (San Francisco)**: 30 seeded San Francisco parking lots across Union Square, SoMa, Embarcadero, Mission District, Fisherman's Wharf, Chase Center, and more, rendered with Leaflet + OpenStreetMap.
- **Near Real-Time Availability**: Background rush-hour sensor simulator streams occupancy changes every 3 seconds over WebSocket (`/ws/availability`) with automatic polling fallback.
- **Smart Recommendation Engine**: 5-factor weighted scoring (`proximity`, `price`, `availability`, `walk_time`, `amenity_match`) with 4 presets (**Smart Pick**, **Closest**, **Cheapest**, **Safest Bet**) and plain-language reasons.
- **10-Minute Atomic Holds & Reservations**: Thread-safe atomic spot decrement with a 10-minute TTL countdown timer, confirmation, cancellation, and automatic expiry release.
- **6-Hour Occupancy Forecast**: Seasonal hour-of-week + recent trend blend with dashed forecast chart styling and honest confidence labels.
- **Operator Dashboard**: Live occupancy gauge, instant price/capacity/hours editor (broadcasts immediately to the driver map), and 12-hour revenue & peak-demand bar charts.

## Demo Accounts
| Role | Email | Password |
| :--- | :--- | :--- |
| **Driver** | `driver@smartpark.demo` | `demo1234` |
| **Operator** | `operator@smartpark.demo` | `demo1234` |

*(One-click demo sign-in buttons are also available on `/auth`.)*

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

### 3. Running Backend Tests
```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```
