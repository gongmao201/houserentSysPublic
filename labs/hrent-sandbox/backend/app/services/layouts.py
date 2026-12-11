from __future__ import annotations

import json
import math
import sqlite3
from collections import defaultdict

from app.schemas import Floorplan, LayoutResponse


class FloorplanValidationError(ValueError):
    def __init__(self, issues: list[str]) -> None:
        self.issues = issues
        super().__init__("; ".join(issues))


def validate_floorplan(plan: Floorplan) -> None:
    issues: list[str] = []
    if plan.schema_version != 5:
        issues.append("仅支持 schemaVersion=5")

    ids: set[str] = set()

    def register(object_id: str, label: str) -> None:
        if not object_id:
            issues.append(f"{label}缺少 ID")
        elif object_id in ids:
            issues.append(f"ID 重复：{object_id}")
        ids.add(object_id)

    for room in plan.rooms:
        register(room.id, "房间")
        if (
            room.x < 0
            or room.y < 0
            or room.x + room.width > plan.canvas.width
            or room.y + room.height > plan.canvas.height
        ):
            issues.append(f"房间「{room.name}」超出图纸边界")

    walls = {wall.id: wall for wall in plan.walls}
    for wall in plan.walls:
        register(wall.id, "墙体")
        if (wall.end.x - wall.start.x) ** 2 + (wall.end.y - wall.start.y) ** 2 < 1:
            issues.append(f"墙体 {wall.id} 长度为零")
    for room in plan.rooms:
        for wall_id in room.wall_ids:
            if wall_id not in walls:
                issues.append(f"房间「{room.name}」引用了不存在的墙体 {wall_id}")

    openings = [*plan.doors, *plan.windows]
    for opening in openings:
        register(opening.id, "门窗")
        wall = walls.get(opening.wall_id)
        if wall is None:
            issues.append(f"门窗 {opening.id} 未依附有效墙体")
            continue
        length = ((wall.end.x - wall.start.x) ** 2 + (wall.end.y - wall.start.y) ** 2) ** 0.5
        if opening.width <= 0 or opening.width > length:
            issues.append(f"门窗 {opening.id} 宽度超出墙体")
            continue
        lower = opening.width / 2
        upper = length - opening.width / 2
        if opening.offset < lower - 0.6 or opening.offset > upper + 0.6:
            issues.append(f"门窗 {opening.id} 中心超出墙体有效区间")
        if opening.type == "window" and (opening.sill_height < 0 or opening.sill_height > 220):
            issues.append(f"窗 {opening.id} 的窗台高度应在 0–220 cm 之间")

    by_wall: dict[str, list] = defaultdict(list)
    for opening in openings:
        by_wall[opening.wall_id].append(opening)
    for wall_id, wall_openings in by_wall.items():
        ordered = sorted(wall_openings, key=lambda item: item.offset - item.width / 2)
        for previous, current in zip(ordered, ordered[1:]):
            if previous.offset + previous.width / 2 > current.offset - current.width / 2 + 0.01:
                issues.append(f"墙体 {wall_id} 上存在重叠门窗")

    room_ids = {room.id for room in plan.rooms}
    wall_ids = set(walls)
    utility_point_ids: set[str] = set()
    for point in plan.utility.points:
        register(point.id, "管线点位")
        utility_point_ids.add(point.id)
        if point.room_id not in room_ids:
            issues.append(f"管线点位 {point.id} 关联了不存在的房间 {point.room_id}")
        if point.x < 0 or point.y < 0 or point.x > plan.canvas.width or point.y > plan.canvas.height:
            issues.append(f"管线点位 {point.id} 超出图纸边界")
    for route in plan.utility.routes:
        register(route.id, "管线")
        if route.from_point_id not in utility_point_ids or route.to_point_id not in utility_point_ids:
            issues.append(f"管线 {route.id} 端点不存在")
        if len(route.path) < 2:
            issues.append(f"管线 {route.id} 路径点不足")

    smart_sensor = {"door_magnet", "water_leak", "motion"}
    smart_logic = {"AND", "OR", "NOT", "TIMER"}
    smart_actuator = {"light", "lock", "ac", "alarm"}
    smart_node_ids: set[str] = set()
    for node in plan.smart.nodes:
        register(node.id, "智能节点")
        smart_node_ids.add(node.id)
        expected = (
            "sensor"
            if node.subtype in smart_sensor
            else "logic"
            if node.subtype in smart_logic
            else "actuator"
        )
        if node.type != expected:
            issues.append(f"智能节点 {node.id} 类型与子类型不匹配")
        if node.room_id not in room_ids:
            issues.append(f"智能节点 {node.id} 关联了不存在的房间 {node.room_id}")
        if node.x < 0 or node.y < 0 or node.x > plan.canvas.width or node.y > plan.canvas.height:
            issues.append(f"智能节点 {node.id} 超出图纸边界")
    indegree = {node.id: 0 for node in plan.smart.nodes}
    outgoing: dict[str, list[str]] = defaultdict(list)
    for edge in plan.smart.edges:
        register(edge.id, "智能连线")
        if edge.from_node_id not in smart_node_ids or edge.to_node_id not in smart_node_ids:
            issues.append(f"智能连线 {edge.id} 端点不存在")
            continue
        if edge.from_node_id == edge.to_node_id:
            issues.append(f"智能连线 {edge.id} 不能自环")
            continue
        source = next(node for node in plan.smart.nodes if node.id == edge.from_node_id)
        target = next(node for node in plan.smart.nodes if node.id == edge.to_node_id)
        if source.type == "actuator":
            issues.append(f"智能连线 {edge.id} 的输出端不能是执行器")
        if target.type == "sensor":
            issues.append(f"智能连线 {edge.id} 的输入端不能是传感器")
        indegree[edge.to_node_id] += 1
        outgoing[edge.from_node_id].append(edge.to_node_id)
    queue = [node_id for node_id, degree in indegree.items() if degree == 0]
    processed = 0
    while queue:
        node_id = queue.pop()
        processed += 1
        for next_id in outgoing.get(node_id, []):
            indegree[next_id] -= 1
            if indegree[next_id] == 0:
                queue.append(next_id)
    if processed != len(plan.smart.nodes):
        issues.append("智能逻辑存在闭环，求值前必须删掉一条连线")

    for item in plan.furniture:
        register(item.id, "家具")
        if not all(
            math.isfinite(value)
            for value in (item.x, item.y, item.width, item.height, item.rotation)
        ):
            issues.append(f"家具「{item.name}」包含非有限坐标或尺寸")
            continue
        if item.width < 20 or item.height < 20:
            issues.append(f"家具「{item.name}」尺寸至少为 20×20 cm")
        if item.room_id is not None and item.room_id not in room_ids:
            issues.append(f"家具「{item.name}」关联了不存在的房间 {item.room_id}")
        if item.wall_id is not None and item.wall_id not in wall_ids:
            issues.append(f"家具「{item.name}」关联了不存在的墙体 {item.wall_id}")

        # 使用旋转后的 AABB 校验画布边界，和前端 furnitureAABB 保持同一口径。
        angle = math.radians(item.rotation % 360)
        aabb_width = abs(item.width * math.cos(angle)) + abs(item.height * math.sin(angle))
        aabb_height = abs(item.width * math.sin(angle)) + abs(item.height * math.cos(angle))
        min_x = item.x - aabb_width / 2
        min_y = item.y - aabb_height / 2
        max_x = item.x + aabb_width / 2
        max_y = item.y + aabb_height / 2
        if (
            min_x < -0.01
            or min_y < -0.01
            or max_x > plan.canvas.width + 0.01
            or max_y > plan.canvas.height + 0.01
        ):
            issues.append(f"家具「{item.name}」旋转后超出图纸边界")

    for comment in plan.comments:
        register(comment.id, "留言")
        if not comment.text.strip():
            issues.append("留言内容不能为空")

    if issues:
        raise FloorplanValidationError(issues)


def normalize_floorplan_payload(raw: object) -> dict:
    """v1/v4 旧库读取时补 utility 并升到 v5；未知版本交给 Pydantic 明确报错。"""
    if not isinstance(raw, dict):
        return {}
    payload = dict(raw)
    version = payload.get("schemaVersion", 5)
    if not isinstance(version, int) or version < 0 or version > 5:
        return payload
    if version <= 4:
        payload["schemaVersion"] = 5
    utility = payload.get("utility")
    if not isinstance(utility, dict):
        payload["utility"] = {"points": [], "routes": []}
    else:
        payload["utility"] = {
            "points": utility.get("points") if isinstance(utility.get("points"), list) else [],
            "routes": utility.get("routes") if isinstance(utility.get("routes"), list) else [],
        }
    for key in ("rooms", "walls", "doors", "windows", "furniture", "comments"):
        if not isinstance(payload.get(key), list):
            payload[key] = []
    smart = payload.get("smart")
    if not isinstance(smart, dict):
        payload["smart"] = {"nodes": [], "edges": []}
    else:
        payload["smart"] = {
            "nodes": smart.get("nodes") if isinstance(smart.get("nodes"), list) else [],
            "edges": smart.get("edges") if isinstance(smart.get("edges"), list) else [],
        }
    return payload


def layout_response_from_row(row: sqlite3.Row) -> LayoutResponse:
    return LayoutResponse(
        layout_id=row["layout_id"],
        version=row["version"],
        data=Floorplan.model_validate(normalize_floorplan_payload(json.loads(row["data_json"]))),
        updated_at=row["updated_at"],
    )


def get_layout_row(connection: sqlite3.Connection, layout_id: str) -> sqlite3.Row | None:
    return connection.execute("SELECT * FROM layouts WHERE layout_id = ?", (layout_id,)).fetchone()
