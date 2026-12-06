#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""部署静态校验：compose / nginx / prometheus / alerts / Dockerfile。
不替代 docker compose config 与 nginx -t，只在本机没有 Docker/Nginx 时兜住结构性错误。
"""
import json
import os
import re
import sys

import yaml

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FAILS = []
PASSES = []


def check(name, cond, detail=""):
    if cond:
        PASSES.append(name + ((": " + detail) if detail else ""))
    else:
        FAILS.append(name + ((": " + detail) if detail else ""))


def read(path):
    with open(os.path.join(ROOT, path), encoding="utf-8") as fh:
        return fh.read()


def main():
    compose = yaml.safe_load(read("docker-compose.yml"))
    services = compose.get("services", {})
    check("compose 四服务", set(services) >= {"mysql", "redis", "api", "web"}, ",".join(sorted(services)))
    check("compose 三数据卷", set(compose.get("volumes", {})) >= {"mysql-data", "redis-data", "upload-data"},
          ",".join(sorted(compose.get("volumes", {}))))
    api = services.get("api", {})
    check("api 依赖 mysql/redis 健康", set(api.get("depends_on", {})) >= {"mysql", "redis"})
    check("api 健康检查 actuator", "actuator/health" in str(api.get("healthcheck", {}).get("test", "")))
    env = api.get("environment", {})
    check("api Redis 指向服务名", str(env.get("REDIS_HOST")) == "redis", str(env.get("REDIS_HOST")))
    check("api DB 指向服务名", "mysql:3306" in str(env.get("DB_URL")), "DB_URL")
    check("api 上传卷", any("upload-data" in str(v) for v in api.get("volumes", [])))
    check("web 端口可覆盖", "WEB_PORT" in str(services.get("web", {}).get("ports", [])))
    check("Dockerfile api", os.path.exists(os.path.join(ROOT, "hrent-api", "Dockerfile")))
    check("Dockerfile web", os.path.exists(os.path.join(ROOT, "hrent-web", "Dockerfile")))

    for name in ("deploy/nginx.container.conf", "deploy/nginx.conf.example"):
        text = read(name)
        check(name + " gzip on", "gzip on;" in text)
        check(name + " gzip_static", "gzip_static on;" in text)
        check(name + " /hrent 反代", "location ^~ /hrent/" in text and "proxy_pass" in text)
        check(name + " 上传上限", "client_max_body_size" in text)

    prom = yaml.safe_load(read("deploy/prometheus/prometheus.yml"))
    scrape = prom.get("scrape_configs", [])
    check("prometheus 抓取 actuator", any("actuator/prometheus" in str(s.get("metrics_path", "")) for s in scrape))
    check("prometheus api 目标", any(("api:9090" in str(s.get("static_configs", [])))
                                     or ("127.0.0.1:9090" in str(s.get("static_configs", []))) for s in scrape))

    alerts = yaml.safe_load(read("deploy/prometheus/alerts.yml"))
    names = [r.get("alert") for g in alerts.get("groups", []) for r in g.get("rules", [])]
    required = {"HrentApiDown", "HrentApiHigh5xxRate", "HrentDbPoolSaturated",
                "HrentAiDailyBudgetNearLimit", "HrentAiDegradedRateHigh", "HrentAiHttp429Sustained"}
    check("告警 6 条", len(names) == 6, str(len(names)))
    check("告警关键规则", required.issubset(set(names)), ",".join(sorted(required - set(names))))

    env_example = read(".env.example")
    for key in ("WECHAT_ENDPOINT", "REDIS_HOST", "REDIS_DATABASE", "TOKEN_REQUIRE_SECRET",
                "AI_DEEPSEEK_ENDPOINT", "DEEPSEEK_API_KEY"):
        check(".env.example " + key, re.search(r"^" + re.escape(key) + r"=", env_example, re.M) is not None)

    print("PASS %d" % len(PASSES))
    for p in PASSES:
        print("  [PASS] " + p)
    if FAILS:
        print("FAIL %d" % len(FAILS))
        for f in FAILS:
            print("  [FAIL] " + f)
        return 1
    print("ALL DEPLOY CHECKS PASSED (static; docker/nginx runtime not installed)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
