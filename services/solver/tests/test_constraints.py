import pytest
from app.schemas import BlockSpec, CampusGridConfig, RoomSpec, SolveRequest, SyncPoolSpec, TimeWindow
from app.cpsat_engine import solve_timetable
from app.preflight import run_preflight


def make_sabah_grid() -> CampusGridConfig:
    return CampusGridConfig(
        workDays=[1, 2, 3, 4, 5],
        dayStartMin=480,
        dayEndMin=1020,
        slotMinutes=30,
        lunchWindows=[
            TimeWindow(day=d, startMin=780, endMin=840, label="Rehat") for d in [1, 2, 3, 4]
        ],
        prayerWindows=[TimeWindow(day=5, startMin=690, endMin=840, label="Solat Jumaat Sabah")],
        blockedSlots=[TimeWindow(day=1, startMin=480, endMin=540, label="Perhimpunan")],
    )


def test_sun_thu_kedah_grid_and_week_bitmask_room_reuse():
    """Verifies Sun-Thu grid (Kedah/Kelantan/Terengganu) and non-overlapping week-bitmask room sharing."""
    kedah_grid = CampusGridConfig(
        workDays=[0, 1, 2, 3, 4],
        dayStartMin=480,
        dayEndMin=600,  # Only 2 hours open per day -> forces tight packing
        slotMinutes=60,
    )
    rooms = [RoomSpec(id=1, code="BK-01", name="Bilik 1", roomType="BILIK_KULIAH", capacity=30)]
    # 2 blocks locked on Sunday 08:00-10:00 in SAME room, but Cohort A runs weeks 1-7 and Cohort B runs weeks 8-14!
    mask_a = (1 << 7) - 1          # weeks 1..7
    mask_b = ((1 << 7) - 1) << 7   # weeks 8..14
    blocks = [
        BlockSpec(
            blockKey="a-0", teachingUnitId=1, courseCode="EDUP1012", label="A", blockIndex=0,
            durationHours=2, effectiveHeadcount=25, activeWeekMask=mask_a,
            lecturerIds=[1], lecturerCodes=["L1"], studentGroupIds=[1],
            isLocked=True, lockedDay=0, lockedStartMin=480, lockedRoomId=1,
        ),
        BlockSpec(
            blockKey="b-0", teachingUnitId=2, courseCode="EDUP1022", label="B", blockIndex=0,
            durationHours=2, effectiveHeadcount=25, activeWeekMask=mask_b,
            lecturerIds=[1], lecturerCodes=["L1"], studentGroupIds=[2],
            isLocked=True, lockedDay=0, lockedStartMin=480, lockedRoomId=1,
        ),
    ]
    res = solve_timetable(SolveRequest(grid=kedah_grid, rooms=rooms, blocks=blocks, timeLimitSeconds=10))
    assert res.status in ("OPTIMAL", "FEASIBLE")
    assert res.hardViolations == 0
    assert len(res.entries) == 2
    assert all(e.day == 0 and e.roomId == 1 for e in res.entries)


def test_sync_pool_parallel_alignment_and_gabungan_capacity():
    """Verifies 5-way Unit Beruniform / PAI-PM sync pool alignment and large Gabungan Dewan routing."""
    grid = make_sabah_grid()
    rooms = [
        RoomSpec(id=1, code="BK-01", name="BK 1", roomType="BILIK_KULIAH", capacity=30),
        RoomSpec(id=2, code="DK-01", name="Dewan Kuliah 1", roomType="DEWAN", capacity=100),
        RoomSpec(id=3, code="SURAU-01", name="Surau", roomType="SURAU", capacity=90),
    ]
    pool = SyncPoolSpec(id=10, name="T3 PAI/PM Split", poolType="RELIGION_SPLIT", preferredDay=3, preferredStartMin=840)
    blocks = [
        BlockSpec(
            blockKey="pai-0", teachingUnitId=101, courseCode="MPU3312", label="PAI (79 pel)",
            blockIndex=0, durationHours=2, requiredRoomType="SURAU", effectiveHeadcount=79,
            syncPoolId=10, lecturerIds=[1], lecturerCodes=["SBE"], studentGroupIds=[1, 2, 3],
        ),
        BlockSpec(
            blockKey="pm-0", teachingUnitId=102, courseCode="MPU3322", label="PM (56 pel)",
            blockIndex=0, durationHours=2, requiredRoomType="DEWAN", effectiveHeadcount=56,
            syncPoolId=10, lecturerIds=[2], lecturerCodes=["JPJ"], studentGroupIds=[1, 2, 3],
        ),
        # Another core course for group 1 must NOT overlap with the sync pool!
        BlockSpec(
            blockKey="core-0", teachingUnitId=103, courseCode="BMMB3253", label="BM K1",
            blockIndex=0, durationHours=2, requiredRoomType="BILIK_KULIAH", effectiveHeadcount=25,
            lecturerIds=[3], lecturerCodes=["VIV"], studentGroupIds=[1],
        ),
    ]
    res = solve_timetable(SolveRequest(grid=grid, rooms=rooms, syncPools=[pool], blocks=blocks, timeLimitSeconds=10))
    assert res.status in ("OPTIMAL", "FEASIBLE")
    assert res.hardViolations == 0
    by_key = {e.blockKey: e for e in res.entries}
    # PAI and PM must share exact same day & startMin, and hit Wed 14:00 preferred slot
    assert by_key["pai-0"].day == by_key["pm-0"].day == 3
    assert by_key["pai-0"].startMin == by_key["pm-0"].startMin == 840
    assert by_key["pai-0"].roomCode == "SURAU-01"
    assert by_key["pm-0"].roomCode == "DK-01"


def test_preflight_catches_sync_pool_self_clash_and_capacity_gap():
    grid = make_sabah_grid()
    rooms = [RoomSpec(id=1, code="BK-01", name="BK 1", roomType="BILIK_KULIAH", capacity=30)]
    blocks = [
        BlockSpec(
            blockKey="p1", teachingUnitId=1, courseCode="MPU3431A", label="Pengakap",
            blockIndex=0, durationHours=2, requiredRoomType="BILIK_KULIAH", effectiveHeadcount=25,
            syncPoolId=1, lecturerIds=[5], lecturerCodes=["RRT"], studentGroupIds=[1, 2],
        ),
        BlockSpec(
            blockKey="p2", teachingUnitId=2, courseCode="MPU3441A", label="Pandu Puteri",
            blockIndex=0, durationHours=2, requiredRoomType="BILIK_KULIAH", effectiveHeadcount=80,  # exceeds room cap 30
            syncPoolId=1, lecturerIds=[5], lecturerCodes=["RRT"], studentGroupIds=[1, 2],  # same lecturer!
        ),
    ]
    pf = run_preflight(SolveRequest(grid=grid, rooms=rooms, blocks=blocks))
    assert not pf.ok
    assert any("Sync Pool" in e for e in pf.errors)
    assert any("Tiada bilik" in e for e in pf.errors)
