import os
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from .schemas import PreflightResponse, SolveRequest, SolveResponse
from .preflight import run_preflight
from .cpsat_engine import solve_timetable

SOLVER_API_KEY = os.getenv("SOLVER_API_KEY", "sjw-solver-internal-key")

app = FastAPI(title="SJW-IPG OR-Tools CP-SAT Solver Service", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def verify_key(x_solver_key: str | None):
    if SOLVER_API_KEY and x_solver_key != SOLVER_API_KEY:
        raise HTTPException(status_code=401, detail="Invalid solver API key")


@app.get("/health")
def health():
    return {"status": "ok", "engine": "ortools-cp-sat"}


@app.post("/preflight", response_model=PreflightResponse)
def preflight_endpoint(req: SolveRequest, x_solver_key: str | None = Header(default=None)):
    verify_key(x_solver_key)
    return run_preflight(req)


@app.post("/solve", response_model=SolveResponse)
def solve_endpoint(req: SolveRequest, x_solver_key: str | None = Header(default=None)):
    verify_key(x_solver_key)
    return solve_timetable(req)
