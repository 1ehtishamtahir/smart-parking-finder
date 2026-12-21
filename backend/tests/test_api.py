from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.main import app


@pytest.fixture()
def client():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
    Base.metadata.create_all(bind=engine)

    def _override_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_db
    with TestClient(app) as tc:
        yield tc
    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=engine)


def test_clean_site_empty_then_load_sample_version_increment_and_delete(client: TestClient):
    r0 = client.get("/api/site")
    assert r0.status_code == 200
    assert r0.json()["site"] is None

    r1 = client.post("/api/site/sample", headers={"X-ParkTwin-Role": "editor"})
    assert r1.status_code == 200
    body1 = r1.json()
    assert body1["site"]["version"] == 1
    assert len(body1["site"]["layout"]["bays"]) == 60
    assert body1["baseline"]["unserved_count"] == 0

    # Save modified layout -> version 2
    layout = body1["site"]["layout"]
    layout["bays"][10]["bay_type"] = "closed"
    r2 = client.post("/api/site", json={"layout": layout}, headers={"X-ParkTwin-Role": "editor"})
    assert r2.status_code == 200
    assert r2.json()["site"]["version"] == 2

    # Create demo work item, then delete site -> work item preserved, site cleared
    demo = client.post("/api/work-items/demo", headers={"X-ParkTwin-Role": "editor"})
    assert demo.status_code == 200

    r_del = client.delete("/api/site", headers={"X-ParkTwin-Role": "editor"})
    assert r_del.status_code == 200
    assert client.get("/api/site").json()["site"] is None
    assert len(client.get("/api/work-items").json()["items"]) == 1


def test_viewer_role_blocked_from_mutations_and_posting(client: TestClient):
    # Viewer cannot load sample site
    r_forbid = client.post("/api/site/sample", headers={"X-ParkTwin-Role": "viewer"})
    assert r_forbid.status_code == 403
    assert client.get("/api/site").json()["site"] is None

    # Editor sets up site & demo work item
    client.post("/api/site/sample", headers={"X-ParkTwin-Role": "editor"})
    wi = client.post("/api/work-items/demo", headers={"X-ParkTwin-Role": "editor"}).json()["item"]

    # Viewer CAN run exploratory what-if and bay finder
    future = (date.today() + timedelta(days=3)).isoformat()
    r_wi = client.post(
        "/api/what-if",
        json={"closed_rows": ["C"], "target_date": future},
        headers={"X-ParkTwin-Role": "viewer"},
    )
    assert r_wi.status_code == 200
    assert r_wi.json()["changed"]["unserved_count"] > 0

    r_find = client.post(
        "/api/find-bay",
        json={"driver_type": "visitor", "time_minute": 540},
        headers={"X-ParkTwin-Role": "viewer"},
    )
    assert r_find.status_code == 200
    assert r_find.json()["found"] is True

    # Viewer CANNOT post comment to work item
    r_post = client.post(
        f"/api/work-items/{wi['id']}/comments",
        json={"closed_rows": ["C"], "target_date": future},
        headers={"X-ParkTwin-Role": "viewer"},
    )
    assert r_post.status_code == 403
    assert len(client.get(f"/api/work-items/{wi['id']}").json()["item"]["comments"]) == 0


def test_demo_work_item_what_if_and_idempotent_comment_post(client: TestClient):
    client.post("/api/site/sample", headers={"X-ParkTwin-Role": "editor"})
    demo = client.post("/api/work-items/demo", headers={"X-ParkTwin-Role": "editor"}).json()["item"]
    assert demo["key"] == "FAC-101"

    future = (date.today() + timedelta(days=4)).isoformat()
    prev = client.post(
        "/api/report-preview",
        json={"work_item_id": demo["id"], "closed_rows": ["C"], "target_date": future},
    )
    assert prev.status_code == 200
    assert "Simulated" in prev.json()["markdown"]

    c1 = client.post(
        f"/api/work-items/{demo['id']}/comments",
        json={"closed_rows": ["C"], "target_date": future},
        headers={"X-ParkTwin-Role": "editor"},
    )
    assert c1.status_code == 200
    assert c1.json()["created"] is True
    assert c1.json()["duplicate_prevented"] is False

    # Second identical click must NOT create a duplicate comment
    c2 = client.post(
        f"/api/work-items/{demo['id']}/comments",
        json={"closed_rows": ["C"], "target_date": future},
        headers={"X-ParkTwin-Role": "editor"},
    )
    assert c2.status_code == 200
    assert c2.json()["created"] is False
    assert c2.json()["duplicate_prevented"] is True

    detail = client.get(f"/api/work-items/{demo['id']}").json()["item"]
    assert len(detail["comments"]) == 1


def test_past_date_and_invalid_demand_shares_rejected_with_422(client: TestClient):
    client.post("/api/site/sample", headers={"X-ParkTwin-Role": "editor"})
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    r = client.post("/api/what-if", json={"closed_rows": ["C"], "target_date": yesterday})
    assert r.status_code == 422

    future = (date.today() + timedelta(days=2)).isoformat()
    bad_demand = {
        "preset_name": "Bad",
        "total_drivers": 60,
        "arrival_peak_hour": 9.0,
        "arrival_spread_minutes": 90,
        "mean_stay_minutes": 180,
        "visitor_share": 50,
        "ev_share": 40,
        "permit_share": 30,
        "seed": 2026,
    }
    r2 = client.post(
        "/api/what-if",
        json={"closed_rows": ["C"], "target_date": future, "demand": bad_demand},
    )
    assert r2.status_code == 422


def test_saved_scenario_replays_original_site_version(client: TestClient):
    s1 = client.post("/api/site/sample", headers={"X-ParkTwin-Role": "editor"}).json()["site"]
    future = (date.today() + timedelta(days=5)).isoformat()
    sc = client.post(
        "/api/scenarios",
        json={"name": "Friday Row C", "closed_rows": ["C"], "target_date": future},
        headers={"X-ParkTwin-Role": "editor"},
    )
    assert sc.status_code == 200
    sc_id = sc.json()["scenario"]["id"]

    # Mutate site to v2
    layout = s1["layout"]
    layout["bays"][15]["bay_type"] = "closed"
    client.post("/api/site", json={"layout": layout}, headers={"X-ParkTwin-Role": "editor"})

    replay = client.get(f"/api/scenarios/{sc_id}/replay")
    assert replay.status_code == 200
    body = replay.json()
    assert body["what_if"]["site_version"] == 1
    assert body["latest_site_version"] == 2


def test_rovo_api_parity_with_what_if_panel(client: TestClient):
    client.post("/api/site/sample", headers={"X-ParkTwin-Role": "editor"})
    future = (date.today() + timedelta(days=4)).isoformat()

    panel = client.post("/api/what-if", json={"closed_rows": ["C"], "target_date": future}).json()
    rovo = client.post(
        "/api/rovo/chat",
        json={"session_id": "sess-1", "message": f"What happens if we close row C on {future}?"},
    ).json()

    assert rovo["what_if"] is not None
    assert rovo["what_if"]["changed"]["unserved_count"] == panel["changed"]["unserved_count"]
    assert rovo["what_if"]["changed"]["shortfall_by_type"] == panel["changed"]["shortfall_by_type"]
