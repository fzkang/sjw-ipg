from collections import defaultdict
from typing import Dict, List, Set, Tuple
from .schemas import BlockSpec, CampusGridConfig, PreflightResponse, RoomSpec, SolveRequest, TimeWindow


def intervals_overlap(s1: int, e1: int, s2: int, e2: int) -> bool:
    return s1 < e2 and s2 < e1


def get_forbidden_windows(grid: CampusGridConfig) -> List[TimeWindow]:
    return [*grid.lunchWindows, *grid.prayerWindows, *grid.blockedSlots]


def compute_valid_starts(grid: CampusGridConfig, duration_hours: int) -> List[Tuple[int, int]]:
    """Returns list of valid (day, startMin) pairs for a block of given duration_hours."""
    dur_min = duration_hours * 60
    step = max(30, grid.slotMinutes)
    forbidden = get_forbidden_windows(grid)
    valid: List[Tuple[int, int]] = []

    for day in grid.workDays:
        t = grid.dayStartMin
        while t + dur_min <= grid.dayEndMin:
            end_t = t + dur_min
            clash = any(
                fw.day == day and intervals_overlap(t, end_t, fw.startMin, fw.endMin)
                for fw in forbidden
            )
            if not clash:
                valid.append((day, t))
            t += step
    return valid


def get_eligible_rooms(block: BlockSpec, rooms: List[RoomSpec]) -> List[RoomSpec]:
    """Determines eligible rooms matching delivery mode, room type, and student headcount."""
    if block.deliveryMode == "DALAM_TALIAN" or block.requiredRoomType == "DALAM_TALIAN":
        virtuals = [r for r in rooms if r.isVirtual or r.roomType == "DALAM_TALIAN"]
        if virtuals:
            return virtuals

    physical = [r for r in rooms if not r.isVirtual]

    # Exact room type match with sufficient capacity
    exact = [
        r for r in physical
        if r.roomType == block.requiredRoomType and r.capacity >= block.effectiveHeadcount
    ]

    # BILIK_KULIAH and SURAU can also overflow into DEWAN when peak slots are full or Gabungan exceeds capacity
    if block.requiredRoomType in ("BILIK_KULIAH", "SURAU"):
        dewan = [r for r in physical if r.roomType == "DEWAN" and r.capacity >= block.effectiveHeadcount]
        return exact + dewan

    return exact


def run_preflight(req: SolveRequest) -> PreflightResponse:
    errors: List[str] = []
    warnings: List[str] = []

    if not req.blocks:
        errors.append("Tiada blok pengajaran untuk dijadualkan.")
        return PreflightResponse(ok=False, errors=errors, warnings=warnings)

    if not req.rooms:
        errors.append("Tiada bilik/ruang dalam inventori kampus.")
        return PreflightResponse(ok=False, errors=errors, warnings=warnings)

    # 1. Compute open weekly teaching hours per room
    one_hr_starts = compute_valid_starts(req.grid, 1)
    # Deduplicate non-overlapping 1-hour slots per day for supply estimate
    open_hours_per_week = 0
    for d in req.grid.workDays:
        day_starts = sorted(s for day, s in one_hr_starts if day == d)
        last_end = -1
        for s in day_starts:
            if s >= last_end:
                open_hours_per_week += 1
                last_end = s + 60

    if open_hours_per_week == 0:
        errors.append("Grid waktu kampus tidak mempunyai sebarang slot terbuka yang sah.")

    # 2. Check each block has valid time starts and eligible rooms
    demand_by_room_type: Dict[str, int] = defaultdict(int)
    lecturer_hours: Dict[int, int] = defaultdict(int)
    lecturer_label: Dict[int, str] = {}
    group_hours: Dict[int, int] = defaultdict(int)
    # Deduplicate sync pool hours for student groups
    group_sync_counted: Set[Tuple[int, int, int]] = set()
    sync_pool_lecturers: Dict[Tuple[int, int], Dict[int, List[str]]] = defaultdict(lambda: defaultdict(list))

    for b in req.blocks:
        starts = compute_valid_starts(req.grid, b.durationHours)
        if not starts:
            errors.append(
                f"Blok {b.courseCode} ({b.durationHours}j) tidak muat dalam mana-mana tetingkap waktu terbuka kampus."
            )

        eligible = get_eligible_rooms(b, req.rooms)
        if not eligible:
            errors.append(
                f"Tiada bilik jenis {b.requiredRoomType} yang muat untuk {b.courseCode} ({b.effectiveHeadcount} pelajar)."
            )
        elif b.deliveryMode == "FIZIKAL" and b.requiredRoomType != "DALAM_TALIAN":
            demand_by_room_type[b.requiredRoomType] += b.durationHours

        for lid, lcode in zip(b.lecturerIds, b.lecturerCodes):
            lecturer_hours[lid] += b.durationHours
            lecturer_label[lid] = lcode
            if b.syncPoolId is not None:
                sync_pool_lecturers[(b.syncPoolId, b.blockIndex)][lid].append(b.courseCode)

        for gid in b.studentGroupIds:
            if b.syncPoolId is not None:
                key = (gid, b.syncPoolId, b.blockIndex)
                if key in group_sync_counted:
                    continue
                group_sync_counted.add(key)
            group_hours[gid] += b.durationHours

    # 3. Room-type capacity supply vs demand
    rooms_by_type: Dict[str, int] = defaultdict(int)
    for r in req.rooms:
        if not r.isVirtual:
            rooms_by_type[r.roomType] += 1

    for rtype, demanded in demand_by_room_type.items():
        supply = rooms_by_type.get(rtype, 0) * open_hours_per_week
        if rtype in ("BILIK_KULIAH", "SURAU"):
            supply += rooms_by_type.get("DEWAN", 0) * open_hours_per_week
        if demanded > supply:
            errors.append(
                f"Kekurangan bilik jenis {rtype}: permintaan {demanded} jam/minggu melebihi kapasiti maksimum {supply} jam/minggu."
            )
        elif supply > 0 and demanded / supply > 0.85:
            warnings.append(
                f"Penggunaan bilik {rtype} sangat padat ({demanded}/{supply} jam = {round(100*demanded/supply)}%)."
            )

    # 4. Lecturer total hours vs open campus hours
    for lid, hrs in lecturer_hours.items():
        if hrs > open_hours_per_week:
            errors.append(
                f"Pensyarah {lecturer_label.get(lid, lid)} mempunyai {hrs} jam/minggu, melebihi jumlah slot terbuka kampus ({open_hours_per_week} jam)."
            )
        elif hrs > 22:
            warnings.append(
                f"Beban pengajaran fizikal {lecturer_label.get(lid, lid)} sangat tinggi ({hrs} jam/minggu)."
            )

    # 5. Student group total hours vs open campus hours
    for gid, hrs in group_hours.items():
        if hrs > open_hours_per_week:
            errors.append(
                f"Kumpulan pelajar #{gid} mempunyai {hrs} jam/minggu, melebihi jumlah slot terbuka kampus ({open_hours_per_week} jam)."
            )

    # 6. Sync pool lecturer self-clash check
    for (pool_id, bidx), lmap in sync_pool_lecturers.items():
        for lid, codes in lmap.items():
            if len(codes) > 1:
                errors.append(
                    f"Percanggahan Sync Pool #{pool_id} (blok {bidx+1}): pensyarah {lecturer_label.get(lid, lid)} mengajar serentak {', '.join(codes)}."
                )

    summary = {
        "totalBlocks": len(req.blocks),
        "totalPhysicalRooms": sum(1 for r in req.rooms if not r.isVirtual),
        "openHoursPerWeek": open_hours_per_week,
        "demandByRoomType": dict(demand_by_room_type),
        "roomsByType": dict(rooms_by_type),
    }

    return PreflightResponse(ok=len(errors) == 0, errors=errors, warnings=warnings, summary=summary)
