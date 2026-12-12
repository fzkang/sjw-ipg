from collections import defaultdict
from typing import Dict, List
from .schemas import PlacedEntry, SolveRequest
from .preflight import get_forbidden_windows, intervals_overlap


def validate_solution(req: SolveRequest, entries: List[PlacedEntry]) -> List[str]:
    """
    Independent post-solve hard-constraint validator.
    Never trusts the solver blindly; verifies 0 clashes across lecturers,
    student groups, physical rooms, forbidden windows, capacities, and sync pools.
    """
    violations: List[str] = []
    block_by_key = {b.blockKey: b for b in req.blocks}
    room_by_id = {r.id: r for r in req.rooms}
    work_days = set(req.grid.workDays)
    forbidden = get_forbidden_windows(req.grid)

    if len(entries) != len(req.blocks):
        violations.append(f"Bilangan entri ({len(entries)}) tidak sepadan dengan blok ({len(req.blocks)}).")

    # 1. Single-entry checks
    for e in entries:
        b = block_by_key.get(e.blockKey)
        r = room_by_id.get(e.roomId)
        if not b:
            violations.append(f"Blok tidak dikenali: {e.blockKey}")
            continue
        if not r:
            violations.append(f"Bilik tidak dikenali: {e.roomId} untuk {b.courseCode}")
            continue
        if e.day not in work_days:
            violations.append(f"{b.courseCode} dijadualkan pada hari bukan bekerja ({e.day}).")
        if e.startMin < req.grid.dayStartMin or e.endMin > req.grid.dayEndMin:
            violations.append(f"{b.courseCode} di luar waktu kampus ({e.startMin}-{e.endMin}).")
        for fw in forbidden:
            if fw.day == e.day and intervals_overlap(e.startMin, e.endMin, fw.startMin, fw.endMin):
                violations.append(f"{b.courseCode} bertindih dengan {fw.label}.")
        if not r.isVirtual and b.effectiveHeadcount > r.capacity:
            violations.append(
                f"{b.courseCode} ({b.effectiveHeadcount} pel.) melebihi kapasiti {r.code} ({r.capacity})."
            )

    # 2. Pairwise overlap checks
    n = len(entries)
    for i in range(n):
        ea = entries[i]
        ba = block_by_key.get(ea.blockKey)
        ra = room_by_id.get(ea.roomId)
        if not ba or not ra:
            continue
        for j in range(i + 1, n):
            eb = entries[j]
            if ea.day != eb.day:
                continue
            if not intervals_overlap(ea.startMin, ea.endMin, eb.startMin, eb.endMin):
                continue
            bb = block_by_key.get(eb.blockKey)
            rb = room_by_id.get(eb.roomId)
            if not bb or not rb:
                continue
            # Week-bitmask overlap check (ITC-2019 style)
            if (ba.activeWeekMask & bb.activeWeekMask) == 0:
                continue

            # Room clash (physical only)
            if ea.roomId == eb.roomId and not ra.isVirtual and not rb.isVirtual:
                violations.append(f"Percanggahan bilik {ra.code}: {ba.courseCode} & {bb.courseCode} (hari {ea.day}).")

            # Lecturer clash
            shared_lects = set(ba.lecturerIds).intersection(bb.lecturerIds)
            if shared_lects:
                violations.append(
                    f"Percanggahan pensyarah {shared_lects}: {ba.courseCode} & {bb.courseCode} (hari {ea.day})."
                )

            # Student group clash (unless same sync pool)
            same_pool = ba.syncPoolId is not None and ba.syncPoolId == bb.syncPoolId
            if not same_pool:
                shared_groups = set(ba.studentGroupIds).intersection(bb.studentGroupIds)
                if shared_groups:
                    violations.append(
                        f"Percanggahan kelas {shared_groups}: {ba.courseCode} & {bb.courseCode} (hari {ea.day})."
                    )

    # 3. Sync pool alignment check
    sync_groups: Dict[tuple, List[PlacedEntry]] = defaultdict(list)
    for e in entries:
        b = block_by_key.get(e.blockKey)
        if b and b.syncPoolId is not None:
            sync_groups[(b.syncPoolId, b.blockIndex)].append(e)

    for (pool_id, bidx), grp in sync_groups.items():
        ref = grp[0]
        for other in grp[1:]:
            if other.day != ref.day or other.startMin != ref.startMin:
                violations.append(
                    f"Sync Pool #{pool_id} blok {bidx} tidak selari: {ref.blockKey} ({ref.day}:{ref.startMin}) vs {other.blockKey} ({other.day}:{other.startMin})."
                )

    return violations
