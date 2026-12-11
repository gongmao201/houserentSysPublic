from __future__ import annotations

import json
import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

BACKEND_ROOT = Path(__file__).resolve().parents[2]
SCENARIO_DIR = Path(os.environ.get("LAB_SCENARIO_DIR", BACKEND_ROOT / "scenarios"))
DEFAULT_SCENARIO_ID = os.environ.get("LAB_SCENARIO", "default")


class ScenarioError(ValueError):
    pass


@dataclass(frozen=True)
class Scenario:
    id: str
    title: str
    description: str
    total_days: int
    starting_cash_cents: int
    daily_cost_cents: int
    market_rate_per_sqm_cents: int
    market_rate_note: str
    applicant_templates: list[dict[str, Any]]
    event_templates: dict[int, dict[str, Any]]

    def summary(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "title": self.title,
            "description": self.description,
            "totalDays": self.total_days,
            "startingCashCents": self.starting_cash_cents,
            "dailyCostCents": self.daily_cost_cents,
            "marketRatePerSqmCents": self.market_rate_per_sqm_cents,
            "marketRateNote": self.market_rate_note,
            "eventCount": len(self.event_templates),
            "applicantCount": len(self.applicant_templates),
        }


def _parse_scenario(path: Path) -> Scenario:
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise ScenarioError(f"场景文件无法读取：{path}") from error
    if not isinstance(raw, dict):
        raise ScenarioError(f"场景文件必须是对象：{path}")

    scenario_id = str(raw.get("id") or path.stem)
    total_days = int(raw.get("totalDays", 3))
    starting_cash = int(raw.get("startingCashCents", 0))
    daily_cost = int(raw.get("dailyCostCents", 0))
    market_rate = int(raw.get("marketRatePerSqmCents", 8000))
    applicants = raw.get("applicantTemplates")
    events = raw.get("eventTemplates")

    if total_days < 1 or total_days > 30:
        raise ScenarioError(f"{scenario_id}: totalDays 必须在 1..30")
    if starting_cash < 0 or daily_cost < 0 or market_rate <= 0:
        raise ScenarioError(f"{scenario_id}: 现金/日成本/市场价不合法")
    if not isinstance(applicants, list) or not applicants:
        raise ScenarioError(f"{scenario_id}: applicantTemplates 不能为空")
    if not isinstance(events, list) or not events:
        raise ScenarioError(f"{scenario_id}: eventTemplates 不能为空")

    event_map: dict[int, dict[str, Any]] = {}
    for event in events:
        if not isinstance(event, dict):
            raise ScenarioError(f"{scenario_id}: eventTemplates 项必须是对象")
        day = int(event.get("day", 0))
        if day < 1 or day > total_days:
            continue
        for key in ("code", "title", "body"):
            if not str(event.get(key) or "").strip():
                raise ScenarioError(f"{scenario_id}: 第 {day} 天事件缺少 {key}")
        for option_key in ("optionA", "optionB"):
            option = event.get(option_key)
            if not isinstance(option, dict):
                raise ScenarioError(f"{scenario_id}: 第 {day} 天缺少 {option_key}")
            if not str(option.get("label") or "").strip():
                raise ScenarioError(f"{scenario_id}: 第 {day} 天 {option_key} 缺少 label")
        event_map[day] = event

    cleaned_applicants: list[dict[str, Any]] = []
    for item in applicants:
        if not isinstance(item, dict):
            raise ScenarioError(f"{scenario_id}: applicantTemplates 项必须是对象")
        cleaned_applicants.append(item)

    return Scenario(
        id=scenario_id,
        title=str(raw.get("title") or scenario_id),
        description=str(raw.get("description") or ""),
        total_days=total_days,
        starting_cash_cents=starting_cash,
        daily_cost_cents=daily_cost,
        market_rate_per_sqm_cents=market_rate,
        market_rate_note=str(raw.get("marketRateNote") or ""),
        applicant_templates=cleaned_applicants,
        event_templates=event_map,
    )


@lru_cache(maxsize=1)
def all_scenarios() -> dict[str, Scenario]:
    if not SCENARIO_DIR.is_dir():
        raise ScenarioError(f"场景目录不存在：{SCENARIO_DIR}")
    scenarios: dict[str, Scenario] = {}
    for path in sorted(SCENARIO_DIR.glob("*.json")):
        scenario = _parse_scenario(path)
        if scenario.id in scenarios:
            raise ScenarioError(f"场景 ID 重复：{scenario.id}")
        scenarios[scenario.id] = scenario
    if not scenarios:
        raise ScenarioError(f"场景目录为空：{SCENARIO_DIR}")
    return scenarios


def get_scenario(scenario_id: str | None = None) -> Scenario:
    scenarios = all_scenarios()
    requested = scenario_id or DEFAULT_SCENARIO_ID
    scenario = scenarios.get(requested)
    if scenario is None:
        raise ScenarioError(f"未知场景：{requested}")
    return scenario


def scenario_for_session(session: Any) -> Scenario:
    try:
        scenario_id = session["scenario_id"]
    except (KeyError, IndexError, TypeError):
        scenario_id = None
    return get_scenario(str(scenario_id) if scenario_id else None)
