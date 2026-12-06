#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
本地外部依赖 mock：DeepSeek chat/completions + 微信 access_token/media_check_async。
仅用于离线联调与 P0 真实网络路径验证，不参与生产部署。

启动：
  python scripts/mock_external.py --port 18099
覆盖：
  AI_DEEPSEEK_ENDPOINT=http://127.0.0.1:18099/v1/chat/completions
  WECHAT_ENDPOINT=http://127.0.0.1:18099
"""
import argparse
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LOG_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                        "logs", "mock_external.log")
_lock = threading.Lock()


def log(line):
    os.makedirs(os.path.dirname(LOG_PATH), exist_ok=True)
    with _lock:
        with open(LOG_PATH, "a", encoding="utf-8") as fh:
            fh.write("%s %s\n" % (time.strftime("%Y-%m-%d %H:%M:%S"), line))


class Handler(BaseHTTPRequestHandler):
    server_version = "hrent-mock/1.0"

    def _json(self, code, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        log("GET " + self.path)
        if self.path.startswith("/cgi-bin/token"):
            self._json(200, {"access_token": "MOCK_WX_TOKEN", "expires_in": 7200})
            return
        if self.path == "/healthz":
            self._json(200, {"status": "ok"})
            return
        self._json(404, {"errcode": 404, "errmsg": "mock: unknown path"})

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b""
        text = raw.decode("utf-8", "replace")
        log("POST %s body=%s" % (self.path, text[:2000]))

        if self.path.startswith("/v1/chat/completions"):
            # 返回 AiGateway.parseIntent 可解析的最小 JSON；usage 用于验证 token 指标。
            content = json.dumps({
                "region": "天河区",
                "budgetMaxYuan": 2500,
                "rooms": 2,
                "tags": ["metro"],
            }, ensure_ascii=False)
            self._json(200, {
                "id": "mock-chatcmpl-1",
                "object": "chat.completion",
                "created": int(time.time()),
                "model": "deepseek-flash",
                "choices": [{
                    "index": 0,
                    "message": {"role": "assistant", "content": content},
                    "finish_reason": "stop",
                }],
                "usage": {
                    "prompt_tokens": 11,
                    "completion_tokens": 7,
                    "total_tokens": 18,
                },
            })
            return

        if self.path.startswith("/wxa/media_check_async"):
            self._json(200, {"errcode": 0, "errmsg": "ok", "trace_id": "MOCK_WX_TRACE"})
            return

        self._json(404, {"errcode": 404, "errmsg": "mock: unknown path"})

    def log_message(self, fmt, *args):
        # 不让默认 access log 污染 stderr；请求已写入 logs/mock_external.log
        return


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=18099)
    parser.add_argument("--host", default="127.0.0.1")
    args = parser.parse_args()
    os.makedirs(os.path.dirname(LOG_PATH), exist_ok=True)
    with open(LOG_PATH, "a", encoding="utf-8") as fh:
        fh.write("\n===== mock start %s =====\n" % time.strftime("%Y-%m-%d %H:%M:%S"))
    srv = ThreadingHTTPServer((args.host, args.port), Handler)
    print("mock external listening on http://%s:%d (log: %s)" % (args.host, args.port, LOG_PATH))
    srv.serve_forever()


if __name__ == "__main__":
    main()
