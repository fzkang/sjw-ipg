from fastapi.testclient import TestClient
from app.main import app, SOLVER_API_KEY

client = TestClient(app)


def test_health_endpoint():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_auth_required_on_preflight():
    res = client.post("/preflight", json={"grid": {}, "rooms": [], "blocks": []})
    assert res.status_code == 401


def test_solve_endpoint_end_to_end():
    payload = {
        "grid": {
            "workDays": [1, 2, 3, 4, 5],
            "dayStartMin": 480,
            "dayEndMin": 1020,
            "slotMinutes": 30,
            "lunchWindows": [{"day": 1, "startMin": 780, "endMin": 840, "label": "Rehat"}],
            "prayerWindows": [{"day": 5, "startMin": 690, "endMin": 840, "label": "Solat Jumaat"}],
            "blockedSlots": [],
        },
        "rooms": [
            {"id": 1, "code": "BK-01", "name": "Bilik 1", "roomType": "BILIK_KULIAH", "capacity": 35, "isVirtual": False},
            {"id": 2, "code": "ONLINE-01", "name": "Maya", "roomType": "DALAM_TALIAN", "capacity": 500, "isVirtual": True},
        ],
        "syncPools": [],
        "blocks": [
            {
                "blockKey": "tu-1-b0",
                "teachingUnitId": 1,
                "courseCode": "EDUP7013",
                "label": "EDUP7013 FZ",
                "blockIndex": 0,
                "durationHours": 2,
                "deliveryMode": "FIZIKAL",
                "requiredRoomType": "BILIK_KULIAH",
                "effectiveHeadcount": 24,
                "activeWeekMask": 16383,
                "lecturerIds": [1],
                "lecturerCodes": ["BHI"],
                "studentGroupIds": [1],
            },
            {
                "blockKey": "tu-1-b1",
                "teachingUnitId": 1,
                "courseCode": "EDUP7013",
                "label": "EDUP7013 DT",
                "blockIndex": 1,
                "durationHours": 1,
                "deliveryMode": "DALAM_TALIAN",
                "requiredRoomType": "DALAM_TALIAN",
                "effectiveHeadcount": 24,
                "activeWeekMask": 16383,
                "lecturerIds": [1],
                "lecturerCodes": ["BHI"],
                "studentGroupIds": [1],
            },
        ],
        "timeLimitSeconds": 10,
    }
    res = client.post("/solve", json=payload, headers={"X-Solver-Key": SOLVER_API_KEY})
    assert res.status_code == 200
    data = res.json()
    assert data["status"] in ("OPTIMAL", "FEASIBLE")
    assert data["hardViolations"] == 0
    assert len(data["entries"]) == 2
    by_key = {e["blockKey"]: e for e in data["entries"]}
    assert by_key["tu-1-b0"]["roomCode"] == "BK-01"
    assert by_key["tu-1-b1"]["roomCode"] == "ONLINE-01"
    assert by_key["tu-1-b0"]["day"] != by_key["tu-1-b1"]["day"]
