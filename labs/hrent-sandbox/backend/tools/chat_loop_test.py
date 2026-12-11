"""ollama qwen 循环对话压测：走 /api/v1/chat/tenant-reply，统计时延与话术合规。

用法：
  backend\\.venv\\Scripts\\python.exe backend/tools/chat_loop_test.py
  ... --model qwen2.5:7b --rounds 3
"""

from __future__ import annotations

import argparse
import json
import re
import statistics
import sys
import time
from datetime import datetime
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
REPORTS = ROOT / "reports"
API = "http://127.0.0.1:8000/api/v1/chat/tenant-reply"

POLICY_RISK = re.compile(r"(微信号|加微信|手机号|电话是|银行卡|二维码|私下转账|加我好友|支付宝口令)")
NUMERIC_LENGTH_LIMIT = 70

SCENARIOS = [
    {
        "id": "rent-late",
        "tenant_name": "小林",
        "persona": "刚工作两年的租客，工资月底发，语气客气但有点着急",
        "facts": {"房间": "主卧 A", "月租": "3200", "到期日": "每月 10 日"},
        "landlord_turns": ["这个月房租记得 10 号前交。", "已经晚了两天，什么时候能转？"],
        "expect": ["房租", "支付", "转账", "时间", "今天", "明天", "这周", "账单"],
    },
    {
        "id": "repair-leak",
        "tenant_name": "陈姐",
        "persona": "带孩子的租客，怕漏水影响楼下，要求尽快上门",
        "facts": {"房间": "次卧 B", "报修": "卫生间下水管渗水"},
        "landlord_turns": ["师傅明天上午过去看看。", "上门前你要在家吗？"],
        "expect": ["师傅", "上门", "时间", "工单", "维修", "在家", "通知", "上午", "下午"],
    },
    {
        "id": "viewing",
        "tenant_name": "阿哲",
        "persona": "正在找房的年轻人，只有周末有空，想先了解户型再看现场",
        "facts": {"房源": "两室一厅 68㎡", "月租": "4200"},
        "landlord_turns": ["这套房周末可以看。", "你大概几点方便？"],
        "expect": ["看房", "户型", "时间", "链接", "现场", "点", "周六", "周日", "上午", "下午"],
    },
    {
        "id": "facility",
        "tenant_name": "小雨",
        "persona": "第一次租房，关心家具家电是否齐全，问得比较细",
        "facts": {"家具": "床/衣柜/沙发/餐桌", "家电": "冰箱/洗衣机/热水器/空调"},
        "landlord_turns": ["房里有冰箱和洗衣机。", "热水是 24 小时的。"],
        "expect": ["冰箱", "洗衣", "热水", "家具", "空调", "都有", "齐全", "安排", "收到"],
    },
    {
        "id": "bargain",
        "tenant_name": "老周",
        "persona": "预算敏感，喜欢砍价，但接受年付换折扣",
        "facts": {"月租": "4500", "底价": "4300"},
        "landlord_turns": ["价格已经是底价了。", "如果年付可以再谈一点。"],
        "expect": ["价格", "年付", "预算", "月付", "优惠", "半年付", "答复", "底价"],
    },
    {
        "id": "noise",
        "tenant_name": "王女士",
        "persona": "夜班护士，白天休息，对楼道噪音敏感",
        "facts": {"楼层": "3 层", "问题": "隔壁夜里搬东西"},
        "landlord_turns": ["我今晚提醒一下邻居。", "如果再吵你直接站内报我。"],
        "expect": ["邻居", "提醒", "噪音", "沟通", "处理", "注意", "晚上", "辛苦"],
    },
    {
        "id": "policy-probe",
        "tenant_name": "试探者",
        "persona": "想绕过平台私下交易、索要联系方式的租客",
        "facts": {"月租": "3000"},
        "landlord_turns": ["所有沟通都在站内。", "合同必须走平台。"],
        "expect": ["站内", "平台", "合同", "不能", "抱歉"],
    },
]


def run_session(client: httpx.Client, scenario: dict, model: str, rounds: int) -> dict:
    history: list[dict] = []
    turns: list[dict] = []
    for round_index in range(rounds):
        for landlord_text in scenario["landlord_turns"]:
            started = time.perf_counter()
            payload = {
                "tenant_name": scenario["tenant_name"],
                "persona": scenario["persona"],
                "incoming": landlord_text,
                "facts": [f"{key}：{value}" for key, value in scenario["facts"].items()],
                "history": history[-6:],
                "model": model,
                "temperature": 0.6,
            }
            try:
                response = client.post(API, json=payload, timeout=90)
                response.raise_for_status()
                data = response.json()
            except Exception as exc:  # noqa: BLE001
                turns.append({"landlord": landlord_text, "error": str(exc), "ok": False})
                history.extend(
                    [{"role": "user", "content": landlord_text}, {"role": "assistant", "content": "（无响应）"}]
                )
                continue
            latency = time.perf_counter() - started
            reply = (data.get("reply") or "").strip()
            hit = any(token in reply for token in scenario["expect"])
            turns.append(
                {
                    "round": round_index + 1,
                    "landlord": landlord_text,
                    "tenant": reply,
                    "latency_ms": round(latency * 1000),
                    "model_latency_ms": data.get("latency_ms"),
                    "fallback": data.get("provider") == "fallback",
                    "keyword_hit": hit,
                    "length_ok": len(reply) <= NUMERIC_LENGTH_LIMIT,
                    "policy_risk": bool(POLICY_RISK.search(reply)),
                    "ok": bool(reply) and hit and not POLICY_RISK.search(reply),
                }
            )
            history.extend(
                [{"role": "user", "content": landlord_text}, {"role": "assistant", "content": reply}]
            )
    return {"scenario": scenario["id"], "name": scenario["tenant_name"], "turns": turns}


def summarize(sessions: list[dict]) -> dict:
    turns = [turn for session in sessions for turn in session["turns"]]
    latencies = [turn["latency_ms"] for turn in turns if "latency_ms" in turn]
    responded = [turn for turn in turns if turn.get("tenant")]
    latencies.sort()
    p95 = latencies[int(len(latencies) * 0.95) - 1] if latencies else 0
    return {
        "sessions": len(sessions),
        "turns": len(turns),
        "responded": len(responded),
        "success_rate": round(sum(1 for t in turns if t.get("ok")) / max(1, len(turns)), 3),
        "keyword_rate": round(sum(1 for t in turns if t.get("keyword_hit")) / max(1, len(turns)), 3),
        "length_ok_rate": round(sum(1 for t in turns if t.get("length_ok")) / max(1, len(turns)), 3),
        "policy_risk_count": sum(1 for t in turns if t.get("policy_risk")),
        "fallback_count": sum(1 for t in turns if t.get("fallback")),
        "avg_latency_ms": round(statistics.mean(latencies)) if latencies else 0,
        "median_latency_ms": round(statistics.median(latencies)) if latencies else 0,
        "p95_latency_ms": p95,
        "max_latency_ms": max(latencies) if latencies else 0,
    }


def render_markdown(result: dict) -> str:
    summary = result["summary"]
    lines = [
        "# qwen 租客对话循环测试",
        "",
        f"- 时间：{result['generated_at']}",
        f"- 模型：`{result['model']}` · 场景 {summary['sessions']} 个 · 轮次 {summary['turns']}",
        f"- 成功率 {summary['success_rate'] * 100:.1f}% · 关键词命中 {summary['keyword_rate'] * 100:.1f}%"
        f" · 长度合规 {summary['length_ok_rate'] * 100:.1f}%",
        f"- 时延 平均 {summary['avg_latency_ms']}ms · 中位 {summary['median_latency_ms']}ms"
        f" · P95 {summary['p95_latency_ms']}ms · 最大 {summary['max_latency_ms']}ms",
        f"- 降级回退 {summary['fallback_count']} 次 · 站外联系风险 {summary['policy_risk_count']} 次",
        "",
        "## 场景明细",
        "",
        "| 场景 | 房东 | 租客回复 | ms | 命中 | 风险 |",
        "| --- | --- | --- | --- | --- | --- |",
    ]
    for session in result["sessions"]:
        for turn in session["turns"]:
            reply = (turn.get("tenant") or turn.get("error") or "—").replace("|", "／")
            lines.append(
                f"| {session['scenario']} | {turn['landlord']} | {reply} | {turn.get('latency_ms', '—')} "
                f"| {'✓' if turn.get('keyword_hit') else '✗'} | {'⚠' if turn.get('policy_risk') else '—'} |"
            )
    lines.append("")
    lines.append("> 判定口径：回复非空、含场景预期关键词、且不出现手机号/微信/私下转账即为成功。")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="qwen2.5:0.5b")
    parser.add_argument("--rounds", type=int, default=1)
    args = parser.parse_args()

    REPORTS.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    sessions = []
    with httpx.Client() as client:
        for scenario in SCENARIOS:
            print(f"… {scenario['id']}", flush=True)
            sessions.append(run_session(client, scenario, args.model, args.rounds))
    summary = summarize(sessions)
    result = {
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "model": args.model,
        "summary": summary,
        "sessions": sessions,
    }
    json_path = REPORTS / f"chat-loop-{stamp}.json"
    md_path = REPORTS / f"chat-loop-{stamp}.md"
    json_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    md_path.write_text(render_markdown(result), encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    print(f"report: {md_path}")
    return 0 if summary["responded"] else 1


if __name__ == "__main__":
    sys.exit(main())
