from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, Request

from app.db import open_db
from app.schemas import (
    ApplicantAcceptInput,
    ApplicantGenerateInput,
    DecisionState,
    EventResolveInput,
)
from app.services.decisions import (
    accept_applicant,
    decision_state,
    refresh_applicants,
    resolve_event,
)
from app.services.operations import ensure_session

router = APIRouter(prefix="/api/v1/decisions", tags=["decisions"])


@router.get("/state", response_model=DecisionState)
def get_decision_state(
    request: Request,
    layout_id: str | None = Query(default=None, alias="layoutId"),
) -> DecisionState:
    with open_db(request.app.state.db_path) as connection:
        with connection:
            session = ensure_session(connection)
            return decision_state(connection, session, layout_id)


@router.post("/applicants/generate", response_model=DecisionState)
def generate_rental_applicants(payload: ApplicantGenerateInput, request: Request) -> DecisionState:
    with open_db(request.app.state.db_path) as connection:
        with connection:
            session = ensure_session(connection)
            return refresh_applicants(connection, session, payload.layout_id)


@router.post("/applicants/{applicant_id}/accept", response_model=DecisionState)
def accept_rental_applicant(
    applicant_id: str, payload: ApplicantAcceptInput, request: Request
) -> DecisionState:
    with open_db(request.app.state.db_path) as connection:
        try:
            with connection:
                session = ensure_session(connection)
                return accept_applicant(connection, session, applicant_id, payload.room_label.strip())
        except LookupError as cause:
            raise HTTPException(
                status_code=404,
                detail={"code": str(cause), "message": "申请者不存在或已离开候选名单"},
            ) from cause
        except ValueError as cause:
            code = str(cause)
            messages = {
                "ALREADY_LEASED": "本次试营业已经签约一位租客，不能重复接受",
                "APPLICANT_NOT_OPEN": "该申请者已经处理过",
                "APPLICANT_REFUSED": "挂牌价超过该申请者预算，对方拒绝签约；请降价或换人",
            }
            raise HTTPException(
                status_code=409,
                detail={"code": code, "message": messages.get(code, "当前不能接受该申请")},
            ) from cause


@router.post("/events/{event_id}/resolve", response_model=DecisionState)
def resolve_decision_event(
    event_id: str, payload: EventResolveInput, request: Request
) -> DecisionState:
    with open_db(request.app.state.db_path) as connection:
        try:
            with connection:
                session = ensure_session(connection)
                return resolve_event(connection, session, event_id, payload.choice)
        except LookupError as cause:
            raise HTTPException(
                status_code=404,
                detail={"code": str(cause), "message": "事件不存在"},
            ) from cause
        except ValueError as cause:
            raise HTTPException(
                status_code=409,
                detail={"code": str(cause), "message": "该事件已处理，不能重复结算"},
            ) from cause
