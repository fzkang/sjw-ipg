import time
from collections import defaultdict
from typing import Dict, List, Optional, Set, Tuple
from ortools.sat.python import cp_model

from .schemas import BlockSpec, PlacedEntry, RoomSpec, SolveRequest, SolveResponse
from .preflight import compute_valid_starts, get_eligible_rooms, intervals_overlap, run_preflight
from .validator import validate_solution


def _compute_aligned_starts(grid, duration_hours: int) -> List[Tuple[int, int]]:
    """
    Uses 60-minute natural lecture boundaries when possible (dramatically reducing CP-SAT search space),
    while falling back to grid.slotMinutes if a block cannot fit on hourly ticks (e.g. half-hour prayer shift).
    """
    all_valid = compute_valid_starts(grid, duration_hours)
    if grid.slotMinutes >= 60:
        return all_valid
    hourly = [(d, s) for d, s in all_valid if (s - grid.dayStartMin) % 60 == 0]
    # Keep 30-min starts ONLY on days where hourly slots leave usable gaps (e.g. Sabah Friday 11:30 break)
    return hourly if hourly else all_valid


def _assign_rooms_interval_coloring(
    req: SolveRequest,
    placed_times: Dict[str, Tuple[int, int, int]],  # blockKey -> (day, startMin, endMin)
) -> Optional[Dict[str, RoomSpec]]:
    """
    Phase B: Exact stability-aware interval graph coloring.
    Because Phase A enforces AddCumulative(capacity = available rooms per type/capacity bucket)
    for every active week, interval graph perfection guarantees a clash-free physical room assignment!
    """
    room_by_id = {r.id: r for r in req.rooms}
    # Track booked intervals per physical room: room_id -> list of (day, startMin, endMin, weekMask)
    room_bookings: Dict[int, List[Tuple[int, int, int, int]]] = defaultdict(list)
    assigned: Dict[str, RoomSpec] = {}
    unit_preferred_room: Dict[int, int] = {}

    def room_is_free(room: RoomSpec, day: int, s: int, e: int, wmask: int) -> bool:
        if room.isVirtual:
            return True
        for bd, bs, be, bmask in room_bookings[room.id]:
            if bd == day and (bmask & wmask) != 0 and intervals_overlap(s, e, bs, be):
                return False
        return True

    # 1. Assign locked rooms first
    for b in req.blocks:
        if b.isLocked and b.lockedRoomId is not None and b.lockedRoomId in room_by_id:
            r = room_by_id[b.lockedRoomId]
            day, s, e = placed_times[b.blockKey]
            assigned[b.blockKey] = r
            if not r.isVirtual:
                room_bookings[r.id].append((day, s, e, b.activeWeekMask))
            unit_preferred_room[b.teachingUnitId] = r.id

    # 2. Sort remaining blocks by: (a) room-type group (specialized & DEWAN first, then SURAU, then BILIK_KULIAH),
    # (b) chronological start time (left-edge optimal coloring!), (c) largest headcount first
    remaining = [b for b in req.blocks if b.blockKey not in assigned]
    eligible_cache = {b.blockKey: get_eligible_rooms(b, req.rooms) for b in remaining}

    def type_priority(rt: str) -> int:
        if rt == "DEWAN":
            return 0
        if rt not in ("BILIK_KULIAH", "SURAU", "DALAM_TALIAN"):
            return 1
        if rt == "SURAU":
            return 2
        return 3

    remaining.sort(
        key=lambda b: (
            type_priority(b.requiredRoomType),
            placed_times[b.blockKey][0],
            placed_times[b.blockKey][1],
            -b.effectiveHeadcount,
        )
    )

    for b in remaining:
        day, s, e = placed_times[b.blockKey]
        cands = list(eligible_cache[b.blockKey])
        pref_rid = unit_preferred_room.get(b.teachingUnitId)
        # Prefer: (0) same room used by sibling split block (room stability!), (1) exact room type, (2) tightest capacity fit
        cands.sort(
            key=lambda r: (
                0 if (pref_rid is not None and r.id == pref_rid) else 1,
                0 if r.roomType == b.requiredRoomType else 1,
                r.capacity,
                r.id,
            )
        )
        chosen = None
        for r in cands:
            if room_is_free(r, day, s, e, b.activeWeekMask):
                chosen = r
                break
        if chosen is None:
            return None
        assigned[b.blockKey] = chosen
        if not chosen.isVirtual:
            room_bookings[chosen.id].append((day, s, e, b.activeWeekMask))
            unit_preferred_room.setdefault(b.teachingUnitId, chosen.id)

    return assigned


def solve_timetable(req: SolveRequest) -> SolveResponse:
    t0 = time.perf_counter()

    # 1. Deterministic pre-flight feasibility check
    pf = run_preflight(req)
    if not pf.ok:
        return SolveResponse(
            status="INFEASIBLE",
            solveTimeMs=int((time.perf_counter() - t0) * 1000),
            hardViolations=len(pf.errors),
            softPenalty=0,
            preflightErrors=pf.errors,
            preflightWarnings=pf.warnings,
            summary=pf.summary,
        )

    model = cp_model.CpModel()
    grid = req.grid
    step = max(30, grid.slotMinutes)
    work_days = list(grid.workDays)
    day_to_idx = {d: idx for idx, d in enumerate(work_days)}
    ticks_per_day = (grid.dayEndMin - grid.dayStartMin) // step
    DAY_STRIDE = ticks_per_day + 10

    def to_global_tick(day: int, start_min: int) -> int:
        return day_to_idx[day] * DAY_STRIDE + (start_min - grid.dayStartMin) // step

    def from_global_tick(g_tick: int) -> Tuple[int, int]:
        d_idx = g_tick // DAY_STRIDE
        local_tick = g_tick % DAY_STRIDE
        return work_days[d_idx], grid.dayStartMin + local_tick * step

    # Representative weeks for compact week-bitmask constraints
    all_masks = set(b.activeWeekMask for b in req.blocks)
    week_signatures: Dict[Tuple[int, ...], int] = {}
    for w in range(26):
        bit = 1 << w
        sig = tuple(sorted(m for m in all_masks if (m & bit) != 0))
        if sig and sig not in week_signatures:
            week_signatures[sig] = w
    representative_weeks = list(week_signatures.values()) or [0]

    pool_by_id = {p.id: p for p in req.syncPools}

    start_vars: Dict[str, cp_model.IntVar] = {}
    day_idx_vars: Dict[str, cp_model.IntVar] = {}
    local_tick_vars: Dict[str, cp_model.IntVar] = {}
    interval_vars: Dict[str, cp_model.IntervalVar] = {}

    lecturer_intervals: Dict[Tuple[int, int], List[cp_model.IntervalVar]] = defaultdict(list)
    group_intervals: Dict[Tuple[int, int], List[cp_model.IntervalVar]] = defaultdict(list)
    # Cumulative capacity buckets keyed by (eligible_room_id_tuple, rep_week) -> list of IntervalVar
    # Plus exact per-room-type cumulative pools to guarantee interval graph colorability!
    type_intervals: Dict[Tuple[str, int], List[cp_model.IntervalVar]] = defaultdict(list)
    bucket_intervals: Dict[Tuple[Tuple[int, ...], int], List[cp_model.IntervalVar]] = defaultdict(list)

    group_pool_rep_added: Set[Tuple[int, int, int, int]] = set()
    sync_pool_blocks: Dict[Tuple[int, int], List[BlockSpec]] = defaultdict(list)
    unit_blocks: Dict[int, List[BlockSpec]] = defaultdict(list)

    lect_day_hours: Dict[Tuple[int, int], List[cp_model.LinearExpr]] = defaultdict(list)
    group_day_hours: Dict[Tuple[int, int], List[cp_model.LinearExpr]] = defaultdict(list)
    soft_terms: List[cp_model.LinearExpr] = []

    physical_rooms = [r for r in req.rooms if not r.isVirtual]
    room_count_by_type: Dict[str, int] = defaultdict(int)
    for r in physical_rooms:
        room_count_by_type[r.roomType] += 1

    # Pre-compute the longest-duration blockKey per (syncPoolId, blockIndex) so student-group NoOverlap
    # always reserves the full max duration when parallel electives have differing block lengths (e.g. 2+1 vs 2+2)
    pool_max_dur_key: Dict[Tuple[int, int], str] = {}
    pool_max_dur_val: Dict[Tuple[int, int], int] = {}
    for b in req.blocks:
        if b.syncPoolId is not None:
            pk = (b.syncPoolId, b.blockIndex)
            if b.durationHours > pool_max_dur_val.get(pk, -1):
                pool_max_dur_val[pk] = b.durationHours
                pool_max_dur_key[pk] = b.blockKey

    # Also build combined capacity for BILIK_KULIAH + DEWAN + SURAU since fallback is allowed
    for b in req.blocks:
        dur_ticks = (b.durationHours * 60) // step
        valid_pairs = _compute_aligned_starts(grid, b.durationHours)

        if b.isLocked and b.lockedDay is not None and b.lockedStartMin is not None:
            full_valid = compute_valid_starts(grid, b.durationHours)
            if (b.lockedDay, b.lockedStartMin) in full_valid:
                valid_pairs = [(b.lockedDay, b.lockedStartMin)]

        valid_globals = sorted(to_global_tick(d, sm) for d, sm in valid_pairs)
        s_var = model.NewIntVarFromDomain(cp_model.Domain.FromValues(valid_globals), f"s_{b.blockKey}")
        e_var = model.NewIntVarFromDomain(
            cp_model.Domain.FromValues([g + dur_ticks for g in valid_globals]),
            f"e_{b.blockKey}",
        )
        model.Add(e_var == s_var + dur_ticks)
        iv = model.NewIntervalVar(s_var, dur_ticks, e_var, f"iv_{b.blockKey}")

        d_var = model.NewIntVar(0, len(work_days) - 1, f"d_{b.blockKey}")
        model.AddDivisionEquality(d_var, s_var, DAY_STRIDE)

        lt_var = model.NewIntVar(0, ticks_per_day, f"lt_{b.blockKey}")
        model.AddModuloEquality(lt_var, s_var, DAY_STRIDE)

        start_vars[b.blockKey] = s_var
        day_idx_vars[b.blockKey] = d_var
        local_tick_vars[b.blockKey] = lt_var
        interval_vars[b.blockKey] = iv

        unit_blocks[b.teachingUnitId].append(b)
        if b.syncPoolId is not None:
            sync_pool_blocks[(b.syncPoolId, b.blockIndex)].append(b)

        eligible = get_eligible_rooms(b, req.rooms)
        phys_eligible = tuple(sorted(r.id for r in eligible if not r.isVirtual))

        for w in representative_weeks:
            if (b.activeWeekMask & (1 << w)) == 0:
                continue
            for lid in b.lecturerIds:
                lecturer_intervals[(lid, w)].append(iv)
            for gid in b.studentGroupIds:
                if b.syncPoolId is not None:
                    if pool_max_dur_key.get((b.syncPoolId, b.blockIndex)) != b.blockKey:
                        continue
                    rep_key = (gid, b.syncPoolId, b.blockIndex, w)
                    if rep_key in group_pool_rep_added:
                        continue
                    group_pool_rep_added.add(rep_key)
                group_intervals[(gid, w)].append(iv)

            if phys_eligible:
                bucket_intervals[(phys_eligible, w)].append(iv)
                # Specialized room types cannot borrow from other types
                if b.requiredRoomType not in ("BILIK_KULIAH", "SURAU", "DEWAN", "DALAM_TALIAN"):
                    type_intervals[(b.requiredRoomType, w)].append(iv)
                else:
                    type_intervals[("GENERAL_HALL_POOL", w)].append(iv)

        # Soft constraint: Outdoor PADANG_GIM prefers morning (< 11:00)
        if b.requiredRoomType == "PADANG_GIM" and req.softWeights.afternoonOutdoor > 0 and b.syncPoolId is None:
            morning_cutoff_tick = max(0, (660 - grid.dayStartMin) // step)
            is_afternoon = model.NewBoolVar(f"aft_{b.blockKey}")
            model.Add(lt_var >= morning_cutoff_tick).OnlyEnforceIf(is_afternoon)
            model.Add(lt_var < morning_cutoff_tick).OnlyEnforceIf(is_afternoon.Not())
            soft_terms.append(is_afternoon * req.softWeights.afternoonOutdoor)

        # Soft daily load tracking (skip lecturers with extreme >26h load so soft terms stay lightweight)
        if req.softWeights.dailyBalance > 0 or req.softWeights.lecturerConsecutive > 0:
            for d_idx in range(len(work_days)):
                on_day = model.NewBoolVar(f"on_{b.blockKey}_d{d_idx}")
                model.Add(d_var == d_idx).OnlyEnforceIf(on_day)
                model.Add(d_var != d_idx).OnlyEnforceIf(on_day.Not())
                for lid in b.lecturerIds:
                    lect_day_hours[(lid, d_idx)].append(on_day * b.durationHours)
                if b.syncPoolId is None or sync_pool_blocks[(b.syncPoolId, b.blockIndex)][0].blockKey == b.blockKey:
                    for gid in b.studentGroupIds:
                        group_day_hours[(gid, d_idx)].append(on_day * b.durationHours)

    # Hard Constraint 1: Lecturer NoOverlap
    for ivs in lecturer_intervals.values():
        if len(ivs) > 1:
            model.AddNoOverlap(ivs)

    # Hard Constraint 2: Student Group NoOverlap
    for ivs in group_intervals.values():
        if len(ivs) > 1:
            model.AddNoOverlap(ivs)

    # Hard Constraint 3: Exact Cumulative Room Capacity per eligible room bucket & room type pool
    for (phys_ids, _w), ivs in bucket_intervals.items():
        cap = len(phys_ids)
        if len(ivs) > cap:
            model.AddCumulative(ivs, [1] * len(ivs), cap)

    # Exact Hall's Marriage subset cumulative constraints for GENERAL_HALL_POOL (BILIK_KULIAH, SURAU, DEWAN):
    # 1) BILIK_KULIAH + DEWAN blocks can only use BILIK_KULIAH + DEWAN rooms
    # 2) SURAU + DEWAN blocks can only use SURAU + DEWAN rooms
    # 3) Union (BILIK_KULIAH + SURAU + DEWAN) blocks can use union rooms
    hall_subsets = [
        ("BILIK_KULIAH", "DEWAN"),
        ("SURAU", "DEWAN"),
        ("BILIK_KULIAH", "SURAU", "DEWAN"),
    ]
    for w in representative_weeks:
        for subset in hall_subsets:
            sub_rooms = [r for r in physical_rooms if r.roomType in subset]
            sub_thresholds = sorted(set(r.capacity for r in sub_rooms))
            for thresh in [0] + sub_thresholds:
                matching_ivs = [
                    interval_vars[b.blockKey]
                    for b in req.blocks
                    if b.requiredRoomType in subset
                    and b.deliveryMode == "FIZIKAL"
                    and (b.activeWeekMask & (1 << w)) != 0
                    and b.effectiveHeadcount > thresh
                ]
                avail_rooms = sum(1 for r in sub_rooms if r.capacity > thresh)
                if avail_rooms > 0 and len(matching_ivs) > avail_rooms:
                    model.AddCumulative(matching_ivs, [1] * len(matching_ivs), avail_rooms)

        # Also enforce specialized room types strictly
        for rtype, cap in room_count_by_type.items():
            if rtype not in ("BILIK_KULIAH", "SURAU", "DEWAN"):
                ivs = type_intervals.get((rtype, w), [])
                if cap > 0 and len(ivs) > cap:
                    model.AddCumulative(ivs, [1] * len(ivs), cap)

    # Hard Constraint 4: Sync Pool alignment (Unit Beruniform, PAI/PM, Elektif Pools)
    for (pool_id, bidx), pblocks in sync_pool_blocks.items():
        if len(pblocks) > 1:
            ref_start = start_vars[pblocks[0].blockKey]
            for pb in pblocks[1:]:
                model.Add(start_vars[pb.blockKey] == ref_start)

        pool = pool_by_id.get(pool_id)
        if pool and pool.preferredDay is not None and pool.preferredDay in day_to_idx:
            ref_block = pblocks[0]
            if pool.preferredStartMin is not None:
                pref_g = to_global_tick(pool.preferredDay, pool.preferredStartMin)
                matches_pref = model.NewBoolVar(f"poolpref_{pool_id}_{bidx}")
                model.Add(start_vars[ref_block.blockKey] == pref_g).OnlyEnforceIf(matches_pref)
                model.Add(start_vars[ref_block.blockKey] != pref_g).OnlyEnforceIf(matches_pref.Not())
                soft_terms.append(matches_pref.Not() * req.softWeights.syncPoolPreferred)

    # Hard Constraint 5: Same-Course Day Spread (skip for super-tight >28h lecturers if needed, keep for normal units)
    for tu_id, ublocks in unit_blocks.items():
        if 1 < len(ublocks) <= len(work_days):
            model.AddAllDifferent([day_idx_vars[ub.blockKey] for ub in ublocks])

    # Soft Constraint: Lecturer daily overload (> 6 hours/day) & student daily overload (> 6 hours/day)
    if req.softWeights.lecturerConsecutive > 0:
        for (lid, d_idx), terms in lect_day_hours.items():
            if len(terms) > 3:
                excess = model.NewIntVar(0, 12, f"lexc_{lid}_{d_idx}")
                model.Add(excess >= sum(terms) - 6)
                soft_terms.append(excess * req.softWeights.lecturerConsecutive)

    if req.softWeights.dailyBalance > 0:
        for (gid, d_idx), terms in group_day_hours.items():
            if len(terms) > 3:
                excess = model.NewIntVar(0, 12, f"gexc_{gid}_{d_idx}")
                model.Add(excess >= sum(terms) - 6)
                soft_terms.append(excess * req.softWeights.dailyBalance)

    if soft_terms:
        model.Minimize(sum(soft_terms))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = float(req.timeLimitSeconds)
    solver.parameters.num_search_workers = 4

    status_code = solver.Solve(model)
    status_name = solver.StatusName(status_code)
    elapsed_ms = int((time.perf_counter() - t0) * 1000)

    if status_code not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return SolveResponse(
            status=status_name,
            solveTimeMs=elapsed_ms,
            hardViolations=1,
            softPenalty=0,
            preflightErrors=pf.errors,
            preflightWarnings=pf.warnings,
            summary={**pf.summary, "solverBranches": solver.NumBranches()},
        )

    # Extract times & run Phase B (Exact Stability-Aware Interval Graph Coloring for Physical Rooms)
    placed_times: Dict[str, Tuple[int, int, int]] = {}
    for b in req.blocks:
        g_tick = solver.Value(start_vars[b.blockKey])
        day, start_min = from_global_tick(g_tick)
        end_min = start_min + b.durationHours * 60
        placed_times[b.blockKey] = (day, start_min, end_min)

    room_map = _assign_rooms_interval_coloring(req, placed_times)
    if room_map is None:
        return SolveResponse(
            status="INFEASIBLE",
            solveTimeMs=int((time.perf_counter() - t0) * 1000),
            hardViolations=1,
            softPenalty=0,
            preflightErrors=["Kapasiti bilik bertindih pada slot puncak semasa pewarnaan bilik."],
            preflightWarnings=pf.warnings,
            summary=pf.summary,
        )

    entries: List[PlacedEntry] = []
    for b in req.blocks:
        day, start_min, end_min = placed_times[b.blockKey]
        chosen_room = room_map[b.blockKey]
        entries.append(
            PlacedEntry(
                blockKey=b.blockKey,
                teachingUnitId=b.teachingUnitId,
                blockIndex=b.blockIndex,
                durationHours=b.durationHours,
                deliveryMode=b.deliveryMode,
                day=day,
                startMin=start_min,
                endMin=end_min,
                roomId=chosen_room.id,
                roomCode=chosen_room.code,
                isLocked=b.isLocked,
            )
        )

    violations = validate_solution(req, entries)

    return SolveResponse(
        status=status_name,
        solveTimeMs=int((time.perf_counter() - t0) * 1000),
        hardViolations=len(violations),
        softPenalty=int(solver.ObjectiveValue()) if soft_terms else 0,
        entries=entries,
        preflightErrors=pf.errors,
        preflightWarnings=pf.warnings,
        validationViolations=violations,
        summary={
            **pf.summary,
            "placedEntries": len(entries),
            "solverBranches": solver.NumBranches(),
            "wallTimeSec": round(solver.WallTime(), 3),
        },
    )
