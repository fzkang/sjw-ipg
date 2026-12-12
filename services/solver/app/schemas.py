from typing import Dict, List, Optional
from pydantic import BaseModel, Field


class TimeWindow(BaseModel):
    day: int  # 0=Sun..6=Sat
    startMin: int
    endMin: int
    label: str = ""


class CampusGridConfig(BaseModel):
    workDays: List[int] = Field(default_factory=lambda: [1, 2, 3, 4, 5])
    dayStartMin: int = 480
    dayEndMin: int = 1020
    slotMinutes: int = 30
    lunchWindows: List[TimeWindow] = Field(default_factory=list)
    prayerWindows: List[TimeWindow] = Field(default_factory=list)
    blockedSlots: List[TimeWindow] = Field(default_factory=list)


class RoomSpec(BaseModel):
    id: int
    code: str
    name: str
    roomType: str
    capacity: int
    isVirtual: bool = False


class SyncPoolSpec(BaseModel):
    id: int
    name: str
    poolType: str
    preferredDay: Optional[int] = None
    preferredStartMin: Optional[int] = None


class BlockSpec(BaseModel):
    blockKey: str  # e.g. "tu-12-b0"
    teachingUnitId: int
    courseCode: str
    label: str
    blockIndex: int
    durationHours: int
    deliveryMode: str = "FIZIKAL"  # FIZIKAL | DALAM_TALIAN
    requiredRoomType: str = "BILIK_KULIAH"
    effectiveHeadcount: int = 24
    activeWeekMask: int = 16383
    syncPoolId: Optional[int] = None
    lecturerIds: List[int] = Field(default_factory=list)
    lecturerCodes: List[str] = Field(default_factory=list)
    studentGroupIds: List[int] = Field(default_factory=list)
    # Optional locked placement (when Penyelaras pins a slot)
    isLocked: bool = False
    lockedDay: Optional[int] = None
    lockedStartMin: Optional[int] = None
    lockedRoomId: Optional[int] = None


class SoftWeights(BaseModel):
    studentGaps: int = 10
    lecturerConsecutive: int = 15
    afternoonOutdoor: int = 20
    roomStability: int = 5
    dailyBalance: int = 8
    syncPoolPreferred: int = 30


class SolveRequest(BaseModel):
    grid: CampusGridConfig
    rooms: List[RoomSpec]
    syncPools: List[SyncPoolSpec] = Field(default_factory=list)
    blocks: List[BlockSpec]
    softWeights: SoftWeights = Field(default_factory=SoftWeights)
    timeLimitSeconds: int = Field(default=30, ge=5, le=300)


class PreflightResponse(BaseModel):
    ok: bool
    errors: List[str] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    summary: Dict[str, object] = Field(default_factory=dict)


class PlacedEntry(BaseModel):
    blockKey: str
    teachingUnitId: int
    blockIndex: int
    durationHours: int
    deliveryMode: str
    day: int
    startMin: int
    endMin: int
    roomId: int
    roomCode: str
    isLocked: bool = False


class SolveResponse(BaseModel):
    status: str  # OPTIMAL | FEASIBLE | INFEASIBLE | MODEL_INVALID | UNKNOWN
    solveTimeMs: int
    hardViolations: int
    softPenalty: int
    entries: List[PlacedEntry] = Field(default_factory=list)
    preflightErrors: List[str] = Field(default_factory=list)
    preflightWarnings: List[str] = Field(default_factory=list)
    validationViolations: List[str] = Field(default_factory=list)
    summary: Dict[str, object] = Field(default_factory=dict)
