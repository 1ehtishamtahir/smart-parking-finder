from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient
from app.database import SessionLocal
from app.main import app
from app.models import Reservation


def _login(client: TestClient, email: str, password: str = "demo1234") -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_end_to_end_flows():
    with TestClient(app) as client:
        # 1. Health check & 30 seeded SF lots
        health = client.get("/health")
        assert health.status_code == 200
        assert health.json()["lots_tracked"] == 30

        # 2. Search & ranking presets
        res = client.get("/lots?lat=37.7879&lng=-122.4075&radius_km=5&preset=balanced")
        assert res.status_code == 200
        data = res.json()
        assert data["total"] >= 10
        top_lot = data["lots"][0]
        assert top_lot["recommendation_reason"]
        assert top_lot["score"] > 0

        # 3. Lot detail & 6-hour forecast
        detail = client.get(f"/lots/{top_lot['id']}")
        assert detail.status_code == 200
        assert len(detail.json()["forecast"]) == 6

        forecast = client.get(f"/lots/{top_lot['id']}/forecast")
        assert forecast.status_code == 200
        assert len(forecast.json()["points"]) == 6

        # 4. Login as seeded driver & create 10-min hold -> confirm -> cancel
        driver_headers = _login(client, "driver@smartpark.demo")
        now = datetime.now(timezone.utc)
        hold = client.post(
            "/reservations/hold",
            headers=driver_headers,
            json={
                "lot_id": top_lot["id"],
                "start_time": (now + timedelta(minutes=15)).isoformat(),
                "end_time": (now + timedelta(hours=2, minutes=15)).isoformat(),
                "plate": "7ABC123",
            },
        )
        assert hold.status_code == 201
        hold_data = hold.json()
        assert hold_data["status"] == "held"
        assert hold_data["seconds_remaining"] > 500

        # Confirm hold
        confirm = client.post(f"/reservations/{hold_data['id']}/confirm", headers=driver_headers)
        assert confirm.status_code == 200
        assert confirm.json()["status"] == "confirmed"

        # Cancel upcoming reservation restores spot
        cancel = client.delete(f"/reservations/{hold_data['id']}", headers=driver_headers)
        assert cancel.status_code == 200
        assert cancel.json()["status"] == "cancelled"

        # 5. Operator login, live price edit, and stats
        op_headers = _login(client, "operator@smartpark.demo")
        patch = client.patch(
            f"/operator/lots/{top_lot['id']}",
            headers=op_headers,
            json={"price_per_hour": 6.25},
        )
        assert patch.status_code == 200
        assert patch.json()["price_per_hour"] == 6.25

        stats = client.get(f"/operator/lots/{top_lot['id']}/stats", headers=op_headers)
        assert stats.status_code == 200
        assert len(stats.json()["hourly_stats"]) == 12

        # 6. WebSocket snapshot
        with client.websocket_connect("/ws/availability") as ws:
            msg = ws.receive_json()
            assert msg["type"] == "snapshot"
            assert len(msg["lots"]) == 30


def test_security_and_edge_cases():
    with TestClient(app) as client:
        driver_headers = _login(client, "driver@smartpark.demo")
        op_headers = _login(client, "operator@smartpark.demo")
        now = datetime.now(timezone.utc)

        # 1. Simulator control endpoints require operator auth
        assert client.post("/sim/toggle").status_code == 401
        assert client.post("/sim/event", json={"lot_id": 1, "free_spots": 5}).status_code == 401
        assert client.post("/sim/event", headers=driver_headers, json={"lot_id": 1, "free_spots": 5}).status_code == 403

        # 2. Driver cannot edit operator lots
        assert client.patch("/operator/lots/1", headers=driver_headers, json={"price_per_hour": 1.0}).status_code == 403

        # 3. Past start_time or <15 min duration rejected
        bad_short = client.post(
            "/reservations/hold",
            headers=driver_headers,
            json={
                "lot_id": 1,
                "start_time": (now + timedelta(minutes=10)).isoformat(),
                "end_time": (now + timedelta(minutes=12)).isoformat(),
                "plate": "7ABC123",
            },
        )
        assert bad_short.status_code == 400

        bad_past = client.post(
            "/reservations/hold",
            headers=driver_headers,
            json={
                "lot_id": 1,
                "start_time": (now - timedelta(hours=2)).isoformat(),
                "end_time": (now - timedelta(hours=1)).isoformat(),
                "plate": "7ABC123",
            },
        )
        assert bad_past.status_code == 400

        # 4. Full lot returns 409 and never goes negative
        assert client.post("/sim/event", headers=op_headers, json={"lot_id": 2, "free_spots": 0}).status_code == 200
        full_hold = client.post(
            "/reservations/hold",
            headers=driver_headers,
            json={
                "lot_id": 2,
                "start_time": (now + timedelta(minutes=10)).isoformat(),
                "end_time": (now + timedelta(hours=2)).isoformat(),
                "plate": "7ABC123",
            },
        )
        assert full_hold.status_code == 409
        # Restore spots
        client.post("/sim/event", headers=op_headers, json={"lot_id": 2, "free_spots": 50})

        # 5. Cancelling a past confirmed reservation is rejected (409)
        my_res = client.get("/me/reservations", headers=driver_headers).json()
        past_confirmed = [
            r for r in my_res
            if r["status"] == "confirmed" and datetime.fromisoformat(r["end_time"].replace("Z", "+00:00")) <= now
        ]
        assert len(past_confirmed) >= 1
        assert client.delete(f"/reservations/{past_confirmed[0]['id']}", headers=driver_headers).status_code == 409

        # 6. Expired hold confirmation returns 410 and restores spot
        client.post("/sim/event", headers=op_headers, json={"lot_id": 3, "free_spots": 10})
        h = client.post(
            "/reservations/hold",
            headers=driver_headers,
            json={
                "lot_id": 3,
                "start_time": (now + timedelta(minutes=10)).isoformat(),
                "end_time": (now + timedelta(hours=1, minutes=10)).isoformat(),
                "plate": "9EXP999",
            },
        )
        assert h.status_code == 201
        res_id = h.json()["id"]
        # Force expiry in DB
        db = SessionLocal()
        try:
            row = db.query(Reservation).filter(Reservation.id == res_id).first()
            row.hold_expires_at = now - timedelta(seconds=10)
            db.commit()
        finally:
            db.close()

        expired_confirm = client.post(f"/reservations/{res_id}/confirm", headers=driver_headers)
        assert expired_confirm.status_code == 410
        assert client.get("/lots/3").json()["free_spots"] == 10
