#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
P0 并发冒烟：同一申请 50 线程审批、同一房源最后名额 50 线程押金登记。
依赖：MySQL 测试库、后端已启动、Redis 已启动（验证 Redis 锁路径）。

用法（仓库根目录）：
  python scripts/p0_concurrency_smoke.py
环境变量：
  API_BASE=http://127.0.0.1:18080/hrent
  DB_NAME=house_rent_round1  DB_PASSWORD=...
  MYSQL_BIN=D:\\mysql\\MySQL Server 8.0\\bin\\mysql.exe
"""
import json
import os
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

API_BASE = os.environ.get("API_BASE", "http://127.0.0.1:18080/hrent").rstrip("/")
DB_NAME = os.environ.get("DB_NAME", "house_rent_round1")
MYSQL_BIN = os.environ.get("MYSQL_BIN", r"D:\mysql\MySQL Server 8.0\bin\mysql.exe")
ADMIN_USER = os.environ.get("ADMIN_USER", "admin")
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "123456")
HOUSE_ID = "CONC_HOUSE_01"
THREADS = int(os.environ.get("THREADS", "50"))
RESULT_PATH = os.path.join("logs", "p0-concurrency.json")


def mysql(sql):
    env = dict(os.environ)
    env.setdefault("MYSQL_PWD", os.environ.get("DB_PASSWORD", ""))
    cmd = [MYSQL_BIN, "--host=127.0.0.1", "--user=root", "--database=" + DB_NAME,
           "--default-character-set=utf8mb4", "-N", "-B", "-e", sql]
    p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", env=env)
    if p.returncode != 0:
        raise RuntimeError("mysql failed: %s\n%s" % (sql[:200], p.stderr))
    return p.stdout.strip()


def query(sql):
    out = mysql(sql)
    return [line.split("\t") for line in out.splitlines() if line.strip()]


def http_post(path, form=None, body=None, timeout=20):
    data = None
    headers = {"token": TOKEN}
    if body is not None:
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json; charset=utf-8"
    else:
        data = urllib.parse.urlencode(form or {}).encode("utf-8")
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    req = urllib.request.Request(API_BASE + path, data=data, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", "replace")
            return resp.status, raw
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except Exception as e:  # noqa: BLE001
        return -1, str(e)


def is_success(status, raw):
    if status != 200:
        return False
    try:
        payload = json.loads(raw)
    except Exception:
        return False
    code = str(payload.get("code", ""))
    return code in ("200", "0")


def login():
    global TOKEN
    status, raw = http_post("/user/login", form={"loginName": ADMIN_USER, "password": ADMIN_PASSWORD})
    if status != 200:
        raise RuntimeError("login HTTP %s: %s" % (status, raw[:300]))
    payload = json.loads(raw)
    TOKEN = payload.get("data")
    if not isinstance(TOKEN, str) or len(TOKEN) < 20:
        raise RuntimeError("login no token: %s" % raw[:300])


def setup_approve():
    mysql("""
DELETE FROM hrent_house_renting WHERE house_id='%s';
DELETE FROM hrent_apply_rent WHERE id LIKE 'CONC_%%';
DELETE FROM hrent_house_resource WHERE id='%s';
INSERT INTO hrent_house_resource
(id,province,city,county,address,money,money_fen,area,`describe`,house_type,floor,build_time,rent_type,people_num,latitude,longitude,state,create_by,create_time,del_flag,version)
SELECT '%s',province,city,county,address,money,money_fen,area,`describe`,house_type,floor,build_time,rent_type,1,latitude,longitude,1,'SEEDL1',NOW(),0,0
FROM hrent_house_resource WHERE id='SEEDH0010' LIMIT 1;
INSERT INTO hrent_apply_rent
(id,apply_user_id,house_id,start_time,end_time,state,create_by,create_time,del_flag)
VALUES ('CONC_APPROVE_01','SEEDT1','%s',NOW(),'2027-12-31 00:00:00',0,'SEEDT1',NOW(),0);
""" % (HOUSE_ID, HOUSE_ID, HOUSE_ID, HOUSE_ID))
    rows = query("SELECT state,people_num,version FROM hrent_house_resource WHERE id='%s';" % HOUSE_ID)
    if not rows or rows[0][0] != "1" or rows[0][1] != "1":
        raise RuntimeError("approve fixture invalid: %s" % rows)


def setup_deposit():
    values = []
    for i in range(1, THREADS + 1):
        values.append("('CONC_DEP_%02d','SEEDT1','%s',NOW(),'2027-12-31 00:00:00',1,'SEEDT1',NOW(),0)" % (i, HOUSE_ID))
    mysql("""
DELETE FROM hrent_house_renting WHERE house_id='%s';
DELETE FROM hrent_apply_rent WHERE id LIKE 'CONC_%%';
UPDATE hrent_house_resource SET state=1,version=0 WHERE id='%s';
INSERT INTO hrent_apply_rent
(id,apply_user_id,house_id,start_time,end_time,state,create_by,create_time,del_flag)
VALUES %s;
""" % (HOUSE_ID, HOUSE_ID, ",".join(values)))
    rows = query("SELECT COUNT(*),SUM(state=1) FROM hrent_apply_rent WHERE id LIKE 'CONC_DEP_%%';")
    if not rows or rows[0][0] != str(THREADS):
        raise RuntimeError("deposit fixture invalid: %s" % rows)


def run_parallel(paths, form=None):
    barrier = threading.Barrier(THREADS)

    def one(path):
        barrier.wait(timeout=20)
        return path, http_post(path, form=form)

    results = []
    with ThreadPoolExecutor(max_workers=THREADS) as pool:
        futures = [pool.submit(one, p) for p in paths]
        for f in futures:
            results.append(f.result())
    return results


def summarize(results):
    ok = 0
    status_count = {}
    code_count = {}
    samples = []
    for _, (status, raw) in results:
        status_count[str(status)] = status_count.get(str(status), 0) + 1
        try:
            payload = json.loads(raw)
            code = str(payload.get("code", ""))
            code_count[code] = code_count.get(code, 0) + 1
        except Exception:
            code_count["<non-json>"] = code_count.get("<non-json>", 0) + 1
        if len(samples) < 3:
            samples.append(raw[:300])
        if is_success(status, raw):
            ok += 1
    return ok, status_count, code_count, samples


def main():
    if not os.environ.get("DB_PASSWORD"):
        print("DB_PASSWORD is required", file=sys.stderr)
        return 2
    login()
    summary = {"apiBase": API_BASE, "threads": THREADS, "houseId": HOUSE_ID}

    # ---------- 1) 同一申请 50 线程审批 ----------
    setup_approve()
    paths = ["/applyRent/CONC_APPROVE_01/approve"] * THREADS
    t0 = time.time()
    results = run_parallel(paths)
    elapsed = round(time.time() - t0, 3)
    ok, status_count, code_count, samples = summarize(results)
    apply_row = query("SELECT state,deposit FROM hrent_apply_rent WHERE id='CONC_APPROVE_01';")[0]
    house_row = query("SELECT state,version FROM hrent_house_resource WHERE id='%s';" % HOUSE_ID)[0]
    approve_pass = ok == 1 and apply_row[0] == "1" and float(apply_row[1] or 0) > 0 and house_row[0] == "1"
    summary["approve"] = {
        "elapsedSec": elapsed,
        "success": ok,
        "httpStatus": status_count,
        "code": code_count,
        "samples": samples,
        "applyState": apply_row[0],
        "deposit": apply_row[1],
        "houseState": house_row[0],
        "houseVersion": house_row[1],
        "pass": approve_pass,
    }
    print("[approve] success=%d/%d http=%s code=%s applyState=%s deposit=%s houseState=%s pass=%s"
          % (ok, THREADS, status_count, code_count, apply_row[0], apply_row[1], house_row[0], approve_pass))

    # ---------- 2) 同一房源最后名额 50 线程押金 ----------
    setup_deposit()
    settle = int(os.environ.get("SETTLE_SECONDS", "0"))
    if settle > 0:
        time.sleep(settle)
    paths = ["/applyRent/CONC_DEP_%02d/deposit" % i for i in range(1, THREADS + 1)]
    t0 = time.time()
    results = run_parallel(paths, form={"state": "3"})
    elapsed = round(time.time() - t0, 3)
    ok, status_count, code_count, samples = summarize(results)
    renting_count = query("SELECT COUNT(*) FROM hrent_house_renting WHERE house_id='%s' AND del_flag=0;" % HOUSE_ID)[0][0]
    house_row = query("SELECT state,version FROM hrent_house_resource WHERE id='%s';" % HOUSE_ID)[0]
    state3 = query("SELECT COUNT(*) FROM hrent_apply_rent WHERE id LIKE 'CONC_DEP_%%' AND state=3;")[0][0]
    deposit_pass = ok == 1 and renting_count == "1" and house_row[0] == "2" and state3 == "1"
    summary["deposit"] = {
        "elapsedSec": elapsed,
        "success": ok,
        "httpStatus": status_count,
        "code": code_count,
        "samples": samples,
        "rentingCount": renting_count,
        "houseState": house_row[0],
        "houseVersion": house_row[1],
        "applyState3": state3,
        "pass": deposit_pass,
    }
    print("[deposit] success=%d/%d http=%s code=%s renting=%s houseState=%s version=%s state3=%s pass=%s"
          % (ok, THREADS, status_count, code_count, renting_count, house_row[0], house_row[1], state3, deposit_pass))

    summary["pass"] = approve_pass and deposit_pass
    os.makedirs("logs", exist_ok=True)
    with open(RESULT_PATH, "w", encoding="utf-8") as fh:
        json.dump(summary, fh, ensure_ascii=False, indent=2)
    print("summary -> %s" % RESULT_PATH)
    return 0 if summary["pass"] else 1


if __name__ == "__main__":
    TOKEN = ""
    sys.exit(main())
