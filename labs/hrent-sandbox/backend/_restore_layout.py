import json, sqlite3
from datetime import datetime, timezone

ORIGINAL_ROOMS = {
    'room-corridor', 'room-c39a7575', 'room-750aa290', 'room-f2b2e273',
    'room-f608c13b', 'room-a3458133', 'room-1a669cb5', 'room-ad8c263a',
    'room-a19ead6e', 'room-653851f9',
}

conn = sqlite3.connect('data/landlord.db')
raw = conn.execute("select data_json from layouts where layout_id='wutong-co-living-02'").fetchone()[0]
plan = json.loads(raw)

new_rooms = [r for r in plan['rooms'] if r['id'] not in ORIGINAL_ROOMS]
new_room_ids = {r['id'] for r in new_rooms}
plan['rooms'] = [r for r in plan['rooms'] if r['id'] in ORIGINAL_ROOMS]

removed_walls = {w['id'] for w in plan['walls'] if w.get('roomId') in new_room_ids}
plan['walls'] = [w for w in plan['walls'] if w['id'] not in removed_walls]
plan['doors'] = [d for d in plan['doors'] if d['wallId'] not in removed_walls]
plan['windows'] = [w for w in plan['windows'] if w['wallId'] not in removed_walls]
plan['furniture'] = [f for f in plan['furniture'] if f.get('roomId') not in new_room_ids]

version = max(int(plan.get('version', 1)), 14) + 1
plan['version'] = version
plan['updatedAt'] = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
conn.execute(
    "update layouts set version=?, data_json=?, updated_at=? where layout_id='wutong-co-living-02'",
    (version, json.dumps(plan, ensure_ascii=False), plan['updatedAt']),
)
conn.commit()
print('restored', version, len(plan['rooms']), len(plan['walls']), len(plan['doors']), len(plan['windows']), len(plan['furniture']))
