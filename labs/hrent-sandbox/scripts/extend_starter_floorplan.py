"""Extend the starter floorplan with room functions, a shared kitchen/bath and furniture.

Run from the repository root:
    python scripts/extend_starter_floorplan.py
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TARGETS = [
    ROOT / "frontend" / "src" / "data" / "floorplan.starter.json",
    ROOT / "shared" / "floorplan.starter.json",
    ROOT / "backend" / "app" / "data" / "floorplan.starter.json",
]


def build_furniture() -> list[dict]:
    def item(
        item_id: str,
        item_type: str,
        name: str,
        room_id: str,
        x: float,
        y: float,
        width: float,
        depth: float,
        rotation: float = 0,
        wall_id: str | None = None,
        color: str | None = None,
    ) -> dict:
        data = {
            "id": item_id,
            "type": item_type,
            "name": name,
            "x": x,
            "y": y,
            "width": width,
            "height": depth,
            "rotation": rotation,
            "roomId": room_id,
        }
        if wall_id:
            data["wallId"] = wall_id
        if color:
            data["color"] = color
        return data

    return [
        # A-101
        item("furn-a101-bed", "bed", "A-101 双人床", "room-a101", 420, 410, 150, 200, 0, None, "#C9B9A0"),
        item("furn-a101-nightstand", "nightstand", "A-101 床头柜", "room-a101", 520, 330, 45, 40, 0, None, "#B79B78"),
        item("furn-a101-wardrobe", "wardrobe", "A-101 衣柜", "room-a101", 810, 340, 120, 60, 0, "wall-a101-n", "#BBA98F"),
        item("furn-a101-desk", "desk", "A-101 书桌", "room-a101", 780, 700, 100, 55, 0, None, "#B49A7B"),
        item("furn-a101-chair", "chair", "A-101 椅子", "room-a101", 780, 640, 46, 48, 0, None, "#9F8B72"),
        item("furn-a101-tv", "tv", "A-101 壁挂电视", "room-a101", 345, 560, 120, 28, 90, "wall-a101-w", "#37423D"),
        item("furn-a101-lamp", "lamp", "A-101 落地灯", "room-a101", 700, 700, 40, 35, 0, None, "#D7B36A"),
        # A-102
        item("furn-a102-bed", "bed", "A-102 双人床", "room-a102", 1040, 410, 150, 200, 0, None, "#C9B9A0"),
        item("furn-a102-nightstand", "nightstand", "A-102 床头柜", "room-a102", 1140, 330, 45, 40, 0, None, "#B79B78"),
        item("furn-a102-wardrobe", "wardrobe", "A-102 衣柜", "room-a102", 1430, 340, 120, 60, 0, "wall-a102-n", "#BBA98F"),
        item("furn-a102-desk", "desk", "A-102 书桌", "room-a102", 1380, 700, 100, 55, 0, None, "#B49A7B"),
        item("furn-a102-chair", "chair", "A-102 椅子", "room-a102", 1380, 640, 46, 48, 0, None, "#9F8B72"),
        item("furn-a102-tv", "tv", "A-102 壁挂电视", "room-a102", 1465, 560, 120, 28, 270, "wall-a102-e", "#37423D"),
        item("furn-a102-lamp", "lamp", "A-102 落地灯", "room-a102", 1300, 700, 40, 35, 0, None, "#D7B36A"),
        # B-201
        item("furn-b201-bed", "bed", "B-201 双人床", "room-b201", 420, 1110, 150, 200, 0, None, "#C9B9A0"),
        item("furn-b201-nightstand", "nightstand", "B-201 床头柜", "room-b201", 520, 1030, 45, 40, 0, None, "#B79B78"),
        item("furn-b201-wardrobe", "wardrobe", "B-201 衣柜", "room-b201", 810, 1040, 120, 60, 0, "wall-b201-n", "#BBA98F"),
        item("furn-b201-desk", "desk", "B-201 书桌", "room-b201", 780, 1400, 100, 55, 0, None, "#B49A7B"),
        item("furn-b201-chair", "chair", "B-201 椅子", "room-b201", 700, 1400, 46, 48, 0, None, "#9F8B72"),
        item("furn-b201-tv", "tv", "B-201 壁挂电视", "room-b201", 345, 1260, 120, 28, 90, "wall-b201-w", "#37423D"),
        item("furn-b201-lamp", "lamp", "B-201 落地灯", "room-b201", 650, 1330, 40, 35, 0, None, "#D7B36A"),
        # B-202
        item("furn-b202-bed", "bed", "B-202 双人床", "room-b202", 1360, 1120, 150, 200, 0, None, "#C9B9A0"),
        item("furn-b202-sofa", "sofa", "B-202 三人沙发", "room-b202", 1040, 1120, 180, 82, 0, None, "#9EAE9D"),
        item("furn-b202-tv", "tv", "B-202 壁挂电视", "room-b202", 1130, 1040, 120, 28, 0, "wall-b202-n", "#37423D"),
        item("furn-b202-table", "table", "B-202 餐桌", "room-b202", 1180, 1240, 120, 70, 0, None, "#B49978"),
        item("furn-b202-chair-a", "chair", "B-202 餐椅 A", "room-b202", 1180, 1160, 46, 48, 0, None, "#9F8B72"),
        item("furn-b202-chair-b", "chair", "B-202 餐椅 B", "room-b202", 1180, 1320, 46, 48, 180, None, "#9F8B72"),
        item("furn-b202-lamp", "lamp", "B-202 落地灯", "room-b202", 1440, 1400, 40, 35, 0, None, "#D7B36A"),
        # shared kitchen
        item("furn-kitchen-stove", "stove", "公共厨房灶台", "room-kitchen", 1640, 360, 60, 60, 0, None, "#727A76"),
        item("furn-kitchen-sink", "sink", "公共厨房水槽", "room-kitchen", 1890, 360, 80, 50, 90, "wall-kitchen-e", "#D9DEDB"),
        item("furn-kitchen-fridge", "fridge", "公共厨房冰箱", "room-kitchen", 1880, 710, 70, 70, 0, None, "#D2D7D4"),
        item("furn-kitchen-table", "table", "公共厨房备餐台", "room-kitchen", 1740, 650, 120, 70, 0, None, "#B49978"),
        item("furn-kitchen-chair", "chair", "公共厨房椅子", "room-kitchen", 1740, 570, 46, 48, 0, None, "#9F8B72"),
        item("furn-kitchen-lamp", "lamp", "公共厨房灯具", "room-kitchen", 1620, 700, 40, 35, 0, None, "#D7B36A"),
        # shared bathroom
        item("furn-bath-toilet", "toilet", "公共浴室马桶", "room-bathroom", 1640, 1400, 68, 48, 0, None, "#E8E8E2"),
        item("furn-bath-sink", "sink", "公共浴室洗手台", "room-bathroom", 1880, 1400, 80, 50, 90, "wall-bath-e", "#D9DEDB"),
        item("furn-bath-shower", "shower", "公共浴室淋浴间", "room-bathroom", 1830, 1080, 90, 90, 0, None, "#B9CDD0"),
        item("furn-bath-washer", "washing_machine", "公共浴室洗衣机", "room-bathroom", 1640, 1060, 60, 60, 0, None, "#D6D9D5"),
        item("furn-bath-lamp", "lamp", "公共浴室灯具", "room-bathroom", 1700, 1300, 40, 35, 0, None, "#D7B36A"),
        # corridor
        item("furn-corridor-table", "table", "走廊边桌", "room-corridor", 760, 880, 120, 70, 0, None, "#B49978"),
        item("furn-corridor-chair", "chair", "走廊换鞋椅", "room-corridor", 880, 880, 46, 48, 0, None, "#9F8B72"),
        item("furn-corridor-lamp", "lamp", "走廊壁灯", "room-corridor", 600, 880, 40, 35, 0, None, "#D7B36A"),
    ]


def build_extra_rooms() -> tuple[list[dict], list[dict], list[dict], list[dict]]:
    rooms = [
        {
            "id": "room-kitchen",
            "name": "公共厨房",
            "x": 1570,
            "y": 280,
            "width": 360,
            "height": 500,
            "color": "#E9DFCC",
            "wallIds": ["wall-kitchen-n", "wall-kitchen-e", "wall-kitchen-s", "wall-kitchen-w"],
            "functionType": "kitchen",
        },
        {
            "id": "room-bathroom",
            "name": "公共浴室",
            "x": 1570,
            "y": 980,
            "width": 360,
            "height": 500,
            "color": "#D9E5E2",
            "wallIds": ["wall-bath-n", "wall-bath-e", "wall-bath-s", "wall-bath-w"],
            "functionType": "bathroom",
        },
    ]
    walls = [
        {"id": "wall-kitchen-n", "start": {"x": 1570, "y": 280}, "end": {"x": 1930, "y": 280}, "thickness": 16},
        {"id": "wall-kitchen-e", "start": {"x": 1930, "y": 280}, "end": {"x": 1930, "y": 780}, "thickness": 16},
        {"id": "wall-kitchen-s", "start": {"x": 1930, "y": 780}, "end": {"x": 1570, "y": 780}, "thickness": 16},
        {"id": "wall-kitchen-w", "start": {"x": 1570, "y": 780}, "end": {"x": 1570, "y": 280}, "thickness": 16},
        {"id": "wall-bath-n", "start": {"x": 1570, "y": 980}, "end": {"x": 1930, "y": 980}, "thickness": 16},
        {"id": "wall-bath-e", "start": {"x": 1930, "y": 980}, "end": {"x": 1930, "y": 1480}, "thickness": 16},
        {"id": "wall-bath-s", "start": {"x": 1930, "y": 1480}, "end": {"x": 1570, "y": 1480}, "thickness": 16},
        {"id": "wall-bath-w", "start": {"x": 1570, "y": 1480}, "end": {"x": 1570, "y": 980}, "thickness": 16},
    ]
    doors = [
        {"id": "door-kitchen", "type": "door", "wallId": "wall-kitchen-s", "offset": 180, "width": 90, "swing": "right"},
        {"id": "door-bathroom", "type": "door", "wallId": "wall-bath-n", "offset": 180, "width": 90, "swing": "left"},
    ]
    windows = [
        {"id": "window-kitchen", "type": "window", "wallId": "wall-kitchen-n", "offset": 180, "width": 120, "sillHeight": 90},
        {"id": "window-bathroom", "type": "window", "wallId": "wall-bath-s", "offset": 180, "width": 120, "sillHeight": 90},
    ]
    return rooms, walls, doors, windows


def extend(plan: dict) -> dict:
    room_functions = {
        "room-a101": "bedroom",
        "room-a102": "bedroom",
        "room-b201": "bedroom",
        "room-b202": "bedroom",
        "room-corridor": "corridor",
    }
    for room in plan["rooms"]:
        room["functionType"] = room_functions.get(room["id"], room.get("functionType", "other"))
        if room["id"] == "room-corridor":
            room["width"] = 1610

    existing_room_ids = {room["id"] for room in plan["rooms"]}
    if "room-kitchen" not in existing_room_ids:
        rooms, walls, doors, windows = build_extra_rooms()
        plan["rooms"].extend(rooms)
        plan["walls"].extend(walls)
        plan["doors"].extend(doors)
        plan["windows"].extend(windows)

    plan["furniture"] = build_furniture()
    plan["updatedAt"] = "2026-12-06T09:00:00+08:00"
    return plan


def main() -> None:
    for path in TARGETS:
        data = json.loads(path.read_text(encoding="utf-8"))
        extended = extend(data)
        path.write_text(json.dumps(extended, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"updated {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
