from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, Request

from app.db import open_db
from app.schemas import (
    LabEventInput,
    LabProbeExport,
    LabProbeFinishInput,
    LabProbeRun,
    LabProbeStartInput,
    LabScenarioSummary,
)
from app.services.lab import (
    finish_probe,
    list_probes,
    list_scenarios,
    probe_export,
    record_event,
    start_probe,
)

router = APIRouter(prefix="/api/v1/lab", tags=["lab"])


@router.get("/scenarios", response_model=list[LabScenarioSummary])
def get_lab_scenarios() -> list[LabScenarioSummary]:
    try:
        return list_scenarios()
    except ValueError as cause:
        raise HTTPException(
            status_code=500,
            detail={"code": "LAB_SCENARIO_INVALID", "message": str(cause)},
        ) from cause


@router.get("/probes", response_model=list[LabProbeRun])
def get_lab_probes(
    request: Request,
    limit: int = Query(default=20, ge=1, le=100),
) -> list[LabProbeRun]:
    with open_db(request.app.state.db_path) as connection:
        return list_probes(connection, limit)


@router.post("/probes", response_model=LabProbeRun, status_code=201)
def create_lab_probe(payload: LabProbeStartInput, request: Request) -> LabProbeRun:
    with open_db(request.app.state.db_path) as connection:
        try:
            with connection:
                return start_probe(connection, payload)
        except ValueError as cause:
            raise HTTPException(
                status_code=422,
                detail={"code": "LAB_SCENARIO_INVALID", "message": str(cause)},
            ) from cause


@router.get("/probes/{run_id}", response_model=LabProbeExport)
def get_lab_probe(run_id: str, request: Request) -> LabProbeExport:
    with open_db(request.app.state.db_path) as connection:
        try:
            return probe_export(connection, run_id)
        except LookupError as cause:
            raise HTTPException(
                status_code=404,
                detail={"code": "PROBE_NOT_FOUND", "message": "探针记录不存在"},
            ) from cause


@router.post("/probes/{run_id}/events", response_model=LabProbeRun)
def post_lab_event(run_id: str, payload: LabEventInput, request: Request) -> LabProbeRun:
    if payload.run_id != run_id:
        raise HTTPException(
            status_code=422,
            detail={"code": "PROBE_RUN_MISMATCH", "message": "runId 与 URL 不一致"},
        )
    with open_db(request.app.state.db_path) as connection:
        try:
            with connection:
                record_event(connection, run_id, payload)
                return probe_export(connection, run_id).run
        except LookupError as cause:
            raise HTTPException(
                status_code=404,
                detail={"code": "PROBE_NOT_FOUND", "message": "探针记录不存在"},
            ) from cause
        except ValueError as cause:
            raise HTTPException(
                status_code=409,
                detail={"code": str(cause), "message": "探针已经结束，不能继续记录"},
            ) from cause


@router.post("/probes/{run_id}/finish", response_model=LabProbeExport)
def post_lab_finish(
    run_id: str,
    payload: LabProbeFinishInput,
    request: Request,
) -> LabProbeExport:
    with open_db(request.app.state.db_path) as connection:
        try:
            with connection:
                return finish_probe(connection, run_id, payload)
        except LookupError as cause:
            raise HTTPException(
                status_code=404,
                detail={"code": "PROBE_NOT_FOUND", "message": "探针记录不存在"},
            ) from cause
        except ValueError as cause:
            raise HTTPException(
                status_code=409,
                detail={"code": str(cause), "message": "探针已经结束"},
            ) from cause
