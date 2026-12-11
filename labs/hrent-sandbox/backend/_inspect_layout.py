import sqlite3, json

c = sqlite3.connect('data/landlord.db')
print([r[0] for r in c.execute("select name from sqlite_master where type='table'")])
rows = c.execute('select layout_id, version, updated_at, length(data_json) from layouts').fetchall()
print(rows)
for layout_id, version, updated_at, _ in rows:
    data = json.loads(c.execute('select data_json from layouts where layout_id=? and version=?', (layout_id, version)).fetchone()[0])
    print(layout_id, version, updated_at, len(data.get('rooms', [])), len(data.get('furniture', [])))
