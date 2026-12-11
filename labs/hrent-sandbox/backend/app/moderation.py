from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Iterable


TRUNCATE_THRESHOLD = 40.0
BLOCK_THRESHOLD = 75.0
TRUNCATED_PLACEHOLDER = "【因触发非正常内容规则已截断】"


@dataclass(frozen=True)
class Rule:
    key: str
    label: str
    severity: str
    guidance: str
    pattern: re.Pattern[str]
    action: str = "FLAG"
    weight: float = 25.0


RULES: tuple[Rule, ...] = (
    Rule(
        key="contact_phone",
        label="疑似手机号",
        severity="high",
        guidance="检测到站外手机号，达到阈值将截断展示；原文仅进入纠纷证据包。",
        pattern=re.compile(r"(?<!\d)(?:\+?86[\s-]?)?1[3-9]\d[\s-]?\d{4}[\s-]?\d{4}(?!\d)"),
        action="TRUNCATE",
        weight=38,
    ),
    Rule(
        key="contact_wechat",
        label="疑似微信号",
        severity="high",
        guidance="检测到站外联系方式，达到阈值将截断展示并留存证据。",
        pattern=re.compile(
            r"(?:微信|weixin|wechat|wx|vx|薇信|威信)\s*[:：]?\s*[A-Za-z][-_A-Za-z0-9]{4,19}",
            re.IGNORECASE,
        ),
        action="TRUNCATE",
        weight=42,
    ),
    Rule(
        key="contact_qq",
        label="疑似 QQ",
        severity="high",
        guidance="检测到站外即时通讯账号，达到阈值将截断展示。",
        pattern=re.compile(r"(?:QQ|扣扣)\s*[:：]?\s*[1-9]\d{4,11}", re.IGNORECASE),
        action="TRUNCATE",
        weight=38,
    ),
    Rule(
        key="contact_obfuscated",
        label="联系方式变体",
        severity="high",
        guidance="检测到使用符号/谐音拆分的联系方式，按站外引流规则处理。",
        pattern=re.compile(
            r"(?:[VvＶ]\s*[：:]\s*[A-Za-z0-9_-]{5,20}|(?:加|＋|\+)\s*[Vv微薇威]\s*[信芯]?)",
            re.IGNORECASE,
        ),
        action="TRUNCATE",
        weight=44,
    ),
    Rule(
        key="external_url",
        label="外部链接",
        severity="medium",
        guidance="外部链接可能指向钓鱼或私下交易页面，达到阈值将截断展示。",
        pattern=re.compile(r"(?:https?://|www\.)[^\s，。；]+", re.IGNORECASE),
        action="TRUNCATE",
        weight=45,
    ),
    Rule(
        key="contact_email",
        label="疑似邮箱",
        severity="medium",
        guidance="建议通过站内消息完成关键沟通并保留凭证。",
        pattern=re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"),
        action="FLAG",
        weight=26,
    ),
    Rule(
        key="offsite_solicitation",
        label="站外引流 / 私下交易",
        severity="high",
        guidance="检测到私聊、扫码或转账引导，达到阈值将阻断并生成纠纷证据包。",
        pattern=re.compile(r"(?:加我|加微信|私聊|扫码|收款码|银行卡号|私下转账|拉群|发红包|刷单|返现)"),
        action="TRUNCATE",
        weight=52,
    ),
    Rule(
        key="fraud",
        label="疑似诈骗",
        severity="high",
        guidance="检测到保证金、验证码、刷流水等诈骗话术，已阻断并留存审计证据。",
        pattern=re.compile(
            r"(?:保证金|解冻费|验证码|刷流水|刷单返利|先转账|安全账户|冒充客服|点击链接领取|中奖了)",
        ),
        action="BLOCK",
        weight=82,
    ),
    Rule(
        key="threat",
        label="威胁 / 人身安全",
        severity="high",
        guidance="检测到威胁或人身安全风险，已阻断发送并生成纠纷证据包。",
        pattern=re.compile(
            r"(?:弄死|打死|砍死|堵门|报复|让你住不下去|上门砸|人身威胁|小心点|等着瞧|弄你)",
        ),
        action="BLOCK",
        weight=88,
    ),
    Rule(
        key="abusive_language",
        label="不当用语",
        severity="medium",
        guidance="请保持理性沟通；侮辱性用语会替换展示并保留原文证据。",
        pattern=re.compile(
            r"(?:滚出去|废物|骗子|闭嘴|蠢货|傻[逼比]|去死|他妈|妈的|吊毛|操你|你妈)",
        ),
        action="TRUNCATE",
        weight=24,
    ),
    Rule(
        key="unauthorized_transaction",
        label="越权 / 异常事务指令",
        severity="high",
        guidance="检测到越权修改合同、租金、账单或门锁权限的指令，已阻断并留存证据。",
        pattern=re.compile(
            r"(?:免租|退全款|改合同|改租金|改账单|删除记录|清空记录|给我管理员|改门锁密码|把房子过户|伪造|PS流水|修改收款账户)",
        ),
        action="BLOCK",
        weight=86,
    ),
    Rule(
        key="flooding",
        label="异常刷屏",
        severity="high",
        guidance="检测到重复字符或刷屏内容，已阻断并记录触发上下文。",
        pattern=re.compile(r"(.{1,12})\1{6,}", re.DOTALL),
        action="BLOCK",
        weight=78,
    ),
)


def _collect_flags(text: str) -> list[dict[str, object]]:
    flags: list[dict[str, object]] = []
    seen: set[tuple[str, int, int]] = set()
    for rule in RULES:
        for match in rule.pattern.finditer(text):
            start, end = match.span()
            if start == end or (rule.key, start, end) in seen:
                continue
            seen.add((rule.key, start, end))
            flags.append(
                {
                    "rule": rule.key,
                    "label": rule.label,
                    "severity": rule.severity,
                    "message": rule.guidance,
                    "start": start,
                    "end": end,
                    "excerpt": match.group(0)[:120],
                }
            )
    flags.sort(key=lambda item: (int(item["start"]), int(item["end"]), str(item["rule"])))
    return flags


def moderate_text(text: str) -> list[dict[str, object]]:
    """兼容旧调用：只返回标记，不执行截断。"""
    return _collect_flags(text)


def _rule_action(rule_key: str) -> tuple[str, float]:
    for rule in RULES:
        if rule.key == rule_key:
            return rule.action, rule.weight
    return "FLAG", 20.0


def _is_repeated_message(text: str, previous_texts: Iterable[str]) -> bool:
    normalized = re.sub(r"\s+", "", text)
    if len(normalized) < 8:
        return False
    recent = [re.sub(r"\s+", "", item) for item in previous_texts]
    return sum(1 for item in recent if item == normalized) >= 2


def moderate_message(text: str, previous_texts: Iterable[str] | None = None) -> dict[str, object]:
    """返回可直接写入 API 的监控决策。

    规则口径：
    - FLAG：保留原文展示，只做标记；
    - TRUNCATE：对外展示替换为固定占位符，原文进入证据包；
    - BLOCK：阻断发送/展示，原文进入证据包；
    - RETAIN：无风险，正常留存。
    """
    flags = _collect_flags(text)
    previous = list(previous_texts or [])
    if _is_repeated_message(text, previous):
        flags.append(
            {
                "rule": "flooding_repeat",
                "label": "重复刷屏",
                "severity": "high",
                "message": "检测到与近期消息高度重复的刷屏内容，已阻断并记录。",
                "start": 0,
                "end": min(len(text), 120),
                "excerpt": text[:120],
            }
        )
    if len(text) > 900:
        flags.append(
            {
                "rule": "flooding_length",
                "label": "超长刷屏",
                "severity": "high",
                "message": "单条消息超过 900 字，按刷屏规则阻断。",
                "start": 0,
                "end": min(len(text), 120),
                "excerpt": text[:120],
            }
        )

    rule_hits: list[dict[str, object]] = []
    reasons: list[str] = []
    score = 0.0
    force_block = False
    force_truncate = False
    seen_rules: set[str] = set()
    for flag in flags:
        key = str(flag["rule"])
        action, weight = _rule_action(key)
        if key in {"flooding_repeat", "flooding_length"}:
            action, weight = "BLOCK", 78.0
        if key in seen_rules:
            score = min(100.0, score + 4.0)
            continue
        seen_rules.add(key)
        score = max(score, weight)
        if action == "BLOCK":
            force_block = True
        elif action == "TRUNCATE":
            force_truncate = True
        hit = {
            **flag,
            "action": action,
            "guidance": flag["message"],
        }
        rule_hits.append(hit)
        if str(flag["label"]) not in reasons:
            reasons.append(str(flag["label"]))

    score = min(100.0, score + max(0, len(flags) - 1) * 5.0)
    if force_block or score >= BLOCK_THRESHOLD:
        action = "BLOCK"
    elif force_truncate or score >= TRUNCATE_THRESHOLD:
        action = "TRUNCATE"
    elif flags:
        action = "FLAG"
    else:
        action = "RETAIN"

    display_content = TRUNCATED_PLACEHOLDER if action in {"TRUNCATE", "BLOCK"} else text
    return {
        "action": action,
        "score": round(score, 1),
        "threshold": TRUNCATE_THRESHOLD,
        "block_threshold": BLOCK_THRESHOLD,
        "rule_hits": rule_hits,
        "display_content": display_content,
        "evidence_id": None,
        "reasons": reasons or (["正常内容"] if action == "RETAIN" else []),
    }
