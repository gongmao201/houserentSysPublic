# -*- coding: utf-8 -*-
"""生成课程设计交付文档所需图形资产（HTML/SVG -> PNG，经 Chrome 无头截图）。
用法：python gen_figures.py   （依赖本机 Chrome；输出到 ../*.png）
"""
import os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(HERE, ".."))
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
FONT = '"Microsoft YaHei", "SimHei", "PingFang SC", sans-serif'

BASE_CSS = f"""
* {{ box-sizing: border-box; }}
body {{ margin: 0; background: #ffffff; font-family: {FONT}; color: #1e293b; }}
"""


def shot(name, html, w, h, scale=2):
    html_path = os.path.join(HERE, name + ".html")
    png_path = os.path.join(OUT, name + ".png")
    with open(html_path, "w", encoding="utf-8") as f:
        f.write(html)
    args = [
        CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
        "--default-background-color=FFFFFFFF",
        f"--window-size={w},{h}", f"--force-device-scale-factor={scale}",
        f"--screenshot={png_path}", "file:///" + html_path.replace("\\", "/"),
    ]
    r = subprocess.run(args, capture_output=True, text=True)
    print(name, "->", png_path, os.path.exists(png_path), r.stderr.strip()[-120:] if r.returncode else "")


def svg_page(svg, w, h):
    return f"<!doctype html><html><head><meta charset='utf-8'><style>{BASE_CSS} svg{{display:block}}</style></head><body>{svg}</body></html>"


# ----------------------------------------------------------------------------
# 图 1 · 系统用例图
# ----------------------------------------------------------------------------
def fig_usecase():
    W, H = 1200, 940
    p = []
    p.append(f"<rect x='0' y='0' width='{W}' height='{H}' fill='#ffffff'/>")
    # 系统边界
    p.append("<rect x='196' y='30' width='808' height='880' rx='10' fill='#f8fafc' stroke='#94a3b8' stroke-width='1.6'/>")
    p.append("<text x='600' y='60' text-anchor='middle' font-size='19' font-weight='700' fill='#0f172a'>房屋租赁管理系统（Web 管理端 + 微信小程序）</text>")

    def actor(x, y, label):
        s = []
        s.append(f"<circle cx='{x}' cy='{y-34}' r='13' fill='none' stroke='#0f172a' stroke-width='2.2'/>")
        s.append(f"<line x1='{x}' y1='{y-21}' x2='{x}' y2='{y+12}' stroke='#0f172a' stroke-width='2.2'/>")
        s.append(f"<line x1='{x-22}' y1='{y-8}' x2='{x+22}' y2='{y-8}' stroke='#0f172a' stroke-width='2.2'/>")
        s.append(f"<line x1='{x}' y1='{y+12}' x2='{x-18}' y2='{y+42}' stroke='#0f172a' stroke-width='2.2'/>")
        s.append(f"<line x1='{x}' y1='{y+12}' x2='{x+18}' y2='{y+42}' stroke='#0f172a' stroke-width='2.2'/>")
        s.append(f"<text x='{x}' y='{y+68}' text-anchor='middle' font-size='16' font-weight='700' fill='#0f172a'>{label}</text>")
        return "".join(s)

    # 用例：左列（租客）、右列（房东 / 管理员）
    left = ["注册登录与角色权限", "找房 / 筛选 / 热度榜", "查看房源详情与地图", "收藏房源",
            "预约看房", "提交租房申请", "确认并签署电子合同", "查看 / 支付账单", "提交报修与评价"]
    right = ["用户与房源审核", "字典与菜单管理", "数据统计与报表", "AI 配置与内容审核",
             "发布 / 维护房源", "审核看房 / 租房申请", "收租与确认收款", "处理报修 / 回复评价"]
    LX, RX, RY, STEP, RH = 392, 800, 96, 93, 31
    uc = []
    for i, t in enumerate(left):
        y = RY + STEP * i
        uc.append(("L", i, LX, y))
    for i, t in enumerate(right):
        y = RY + STEP * i
        uc.append(("R", i, RX, y))

    # 连线（先画线，再画椭圆覆盖线头）
    lines = []
    # 租客 → 左列全部
    for i in range(len(left)):
        y = RY + STEP * i
        lines.append(f"<line x1='112' y1='222' x2='{LX-RH-8}' y2='{y}' stroke='#64748b' stroke-width='1.3'/>")
    # 房东（右下）→ 右列 5~8 行（发布/审核/收租/报修评价）
    for i in range(4, 8):
        y = RY + STEP * i
        lines.append(f"<line x1='1090' y1='806' x2='{RX+RH+8}' y2='{y}' stroke='#64748b' stroke-width='1.3'/>")
    # 管理员（右上）→ 右列 1~4 行（审核/字典/统计/AI 配置）
    for i in range(0, 4):
        y = RY + STEP * i
        lines.append(f"<line x1='1090' y1='168' x2='{RX+RH+8}' y2='{y}' stroke='#64748b' stroke-width='1.3'/>")
    p.extend(lines)

    # 用例椭圆
    for side, i, cx, cy in uc:
        t = (left if side == "L" else right)[i]
        p.append(
            f"<ellipse cx='{cx}' cy='{cy}' rx='{RH*4.4:.0f}' ry='{RH}' fill='#eff6ff' stroke='#2563eb' stroke-width='1.5'/>"
            f"<text x='{cx}' y='{cy+6}' text-anchor='middle' font-size='15' fill='#1e3a8a'>{t}</text>")


    p.append(actor(80, 190, "租客"))
    p.append(actor(1118, 806, "房东"))
    p.append(actor(1118, 136, "管理员"))

    # 图例
    p.append("<rect x='220' y='884' width='18' height='12' fill='#eff6ff' stroke='#2563eb'/>")
    p.append("<text x='244' y='895' font-size='12' fill='#334155'>系统用例</text>")
    svg = f"<svg xmlns='http://www.w3.org/2000/svg' width='{W}' height='{H}' viewBox='0 0 {W} {H}'>" + "".join(p) + "</svg>"
    shot("fig_usecase", svg_page(svg, W, H), W, H)


# ----------------------------------------------------------------------------
# 图 2 · 核心业务 E-R 图（实体—联系）
# ----------------------------------------------------------------------------
def fig_er():
    W, H = 1320, 940
    p = [f"<rect width='{W}' height='{H}' fill='#ffffff'/>"]
    EW, EH = 214, 96

    def ent(cx, cy, cn, table, fields, color="#1d4ed8", bg="#eff6ff"):
        x, y = cx - EW / 2, cy - EH / 2
        s = [f"<rect x='{x}' y='{y}' width='{EW}' height='{EH}' rx='8' fill='{bg}' stroke='{color}' stroke-width='1.8'/>"]
        s.append(f"<rect x='{x}' y='{y}' width='{EW}' height='27' rx='8' fill='{color}'/>")
        s.append(f"<rect x='{x}' y='{y+18}' width='{EW}' height='9' fill='{color}'/>")
        s.append(f"<text x='{cx}' y='{y+19}' text-anchor='middle' font-size='13.5' font-weight='700' fill='#ffffff'>{cn}</text>")
        s.append(f"<text x='{cx}' y='{y+44}' text-anchor='middle' font-size='11.5' fill='#334155' font-family='Consolas, monospace'>{table}</text>")
        for k, fl in enumerate(fields):
            s.append(f"<text x='{x+9}' y='{y+62+k*15}' font-size='10' fill='#475569' font-family='Consolas, monospace'>{fl}</text>")
        return "".join(s)

    def rel(cx, cy, label, w=96, h=50):
        pts = f"{cx},{cy-h/2} {cx+w/2},{cy} {cx},{cy+h/2} {cx-w/2},{cy}"
        return (f"<polygon points='{pts}' fill='#fff7ed' stroke='#ea580c' stroke-width='1.6'/>"
                f"<text x='{cx}' y='{cy+4}' text-anchor='middle' font-size='12.5' font-weight='600' fill='#9a3412'>{label}</text>")

    def card(x, y, txt):
        return f"<text x='{x}' y='{y}' text-anchor='middle' font-size='14' font-weight='700' fill='#b91c1c'>{txt}</text>"

    c1, c2, c3 = 190, 620, 1050
    r1, r2, r3 = 96, 372, 704

    # ===== 连线 =====
    L = []
    # 用户 — 发布 — 房源
    L.append(f"<line x1='{c1+EW/2}' y1='{r1}' x2='{c2-EW/2}' y2='{r1}' stroke='#475569' stroke-width='1.5'/>")
    # 房源 — 被预约 — 看房申请
    L.append(f"<line x1='{c2+EW/2}' y1='{r1}' x2='{c3-EW/2}' y2='{r1}' stroke='#475569' stroke-width='1.5'/>")
    # 用户 — 提交 — 租房申请
    L.append(f"<line x1='{c1}' y1='{r1+EH/2}' x2='{c1}' y2='{r2-EH/2}' stroke='#475569' stroke-width='1.5'/>")
    # 房源 — 签约标的 — 合同
    L.append(f"<line x1='{c2}' y1='{r1+EH/2}' x2='{c2}' y2='{r2-EH/2}' stroke='#475569' stroke-width='1.5'/>")
    # 租房申请 — 转为 — 合同
    L.append(f"<line x1='{c1+EW/2}' y1='{r2}' x2='{c2-EW/2}' y2='{r2}' stroke='#475569' stroke-width='1.5'/>")
    # 合同 — 生成 — 租约
    L.append(f"<line x1='{c2+EW/2}' y1='{r2}' x2='{c3-EW/2}' y2='{r2}' stroke='#475569' stroke-width='1.5'/>")
    # 租约 — 结算 — 账单
    L.append(f"<line x1='{c3}' y1='{r2+EH/2}' x2='{c3}' y2='{r3-EH/2}' stroke='#475569' stroke-width='1.5'/>")
    # 租约 — 被评价 — 评价
    L.append(f"<line x1='{c3}' y1='{r2+EH/2}' x2='{c2}' y2='{r3-EH/2}' stroke='#475569' stroke-width='1.5'/>")
    # 租约 — 报修 — 报修单（repair_order.lease_id，在租时必填）
    L.append(f"<line x1='{c3}' y1='{r2+EH/2}' x2='{c1}' y2='{r3-EH/2}' stroke='#475569' stroke-width='1.5'/>")
    p.extend(L)

    # ===== 实体 =====
    p.append(ent(c1, r1, "用户", "sys_user", ["PK id · name / phone", "role: 0租客 1房东 2超管", "role_str / del_flag"]))
    p.append(ent(c2, r1, "房源", "hrent_house_resource", ["PK · FK create_by→sys_user", "money / area / house_type", "state: 0待审 1上架 2拒绝"]))
    p.append(ent(c3, r1, "看房申请", "hrent_apply_view", ["PK id · FK house_id→房源", "FK user_id→sys_user", "apply_date / state"]))
    p.append(ent(c1, r2, "租房申请", "hrent_apply_rent", ["PK id · FK house_id→房源", "FK user_id→sys_user", "start_date / end_date / state"]))
    p.append(ent(c2, r2, "电子合同", "lease_contract", ["PK · UK contract_no", "FK house_id/tenant_id/landlord_id", "rent_fen / deposit_fen / status"]))
    p.append(ent(c3, r2, "租约", "hrent_house_renting", ["PK id · FK house_id→房源", "tenant_id / status / version", "money_fen / actual_end_date"]))
    p.append(ent(c1, r3, "报修单", "repair_order", ["PK · FK lease_id / house_id", "tenant_id / landlord_id / status", "type / description"]))
    p.append(ent(c2, r3, "评价", "review", ["PK id · FK lease_id→租约", "target_type/target_id / reviewer_id", "score / content / status"]))
    p.append(ent(c3, r3, "账单", "hrent_rent", ["PK id · FK house_id→房源", "tenant_id / money_fen / pay_date", "state + bill_item 明细"]))

    # ===== 联系菱形 =====
    p.append(rel((c1 + EW / 2 + c2 - EW / 2) / 2, r1, "发布"))
    p.append(rel((c2 + EW / 2 + c3 - EW / 2) / 2, r1, "被预约"))
    p.append(rel(c1, (r1 + EH / 2 + r2 - EH / 2) / 2, "提交"))
    p.append(rel(c2, (r1 + EH / 2 + r2 - EH / 2) / 2, "签约"))
    p.append(rel((c1 + EW / 2 + c2 - EW / 2) / 2, r2, "审核通过"))
    p.append(rel((c2 + EW / 2 + c3 - EW / 2) / 2, r2, "生效"))
    p.append(rel(c3, (r2 + EH / 2 + r3 - EH / 2) / 2, "结算"))
    p.append(rel((c2 + c3) / 2 - 20, (r2 + EH / 2 + r3 - EH / 2) / 2 - 12, "被评价"))
    p.append(rel(560, (r2 + EH / 2 + r3 - EH / 2) / 2 + 10, "报修"))

    # ===== 基数标注 =====
    p.append(card(c1 + EW / 2 + 16, r1 - 10, "1"))
    p.append(card(c2 - EW / 2 - 16, r1 - 10, "N"))
    p.append(card(c2 + EW / 2 + 16, r1 - 10, "1"))
    p.append(card(c3 - EW / 2 - 16, r1 - 10, "N"))
    p.append(card(c1 - 18, r1 + EH / 2 + 18, "1"))
    p.append(card(c1 - 18, r2 - EH / 2 - 10, "N"))
    p.append(card(c2 + 18, r1 + EH / 2 + 18, "1"))
    p.append(card(c2 + 18, r2 - EH / 2 - 10, "N"))
    p.append(card(c1 + EW / 2 + 16, r2 - 10, "1"))
    p.append(card(c2 - EW / 2 - 16, r2 - 10, "N"))
    p.append(card(c2 + EW / 2 + 16, r2 - 10, "1"))
    p.append(card(c3 - EW / 2 - 16, r2 - 10, "1"))
    p.append(card(c3 + 18, r2 + EH / 2 + 18, "1"))
    p.append(card(c3 + 18, r3 - EH / 2 - 10, "N"))
    p.append(card(c3 - 22, r2 + EH / 2 + 42, "1"))
    p.append(card(c2 + 22, r3 - EH / 2 - 14, "N"))
    p.append(card(905, r2 + EH / 2 + 62, "1"))
    p.append(card(210, r3 - EH / 2 - 10, "N"))

    # 图例
    p.append("<rect x='420' y='898' width='18' height='14' rx='3' fill='#eff6ff' stroke='#1d4ed8'/>")
    p.append("<text x='446' y='910' font-size='12.5' fill='#334155'>实体（矩形：中文名 / 表名 / 关键字段）</text>")
    p.append("<polygon points='720,896 742,905 720,914 698,905' fill='#fff7ed' stroke='#ea580c'/>")
    p.append("<text x='750' y='910' font-size='12.5' fill='#334155'>联系（菱形）　1 / N 为联系基数</text>")

    svg = f"<svg xmlns='http://www.w3.org/2000/svg' width='{W}' height='{H}' viewBox='0 0 {W} {H}'>" + "".join(p) + "</svg>"
    shot("fig_er", svg_page(svg, W, H), W, H)


# ----------------------------------------------------------------------------
# 图 3 · 系统总体架构图
# ----------------------------------------------------------------------------
def fig_arch():
    W, H = 1280, 820
    HTML = f"""<!doctype html><html><head><meta charset='utf-8'><style>
{BASE_CSS}
.wrap{{width:{W}px;height:{H}px;padding:26px 30px;}}
.layer{{display:flex;border-radius:12px;overflow:hidden;margin-bottom:14px;border:1.4px solid #cbd5e1;background:#fff;}}
.ltag{{width:120px;display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:700;color:#fff;writing-mode:vertical-rl;letter-spacing:4px;}}
.lbody{{flex:1;padding:12px 16px;display:flex;gap:12px;align-items:stretch;flex-wrap:wrap;}}
.card{{flex:1;min-width:150px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:9px 11px;font-size:13px;line-height:1.55;}}
.card b{{display:block;font-size:14px;color:#0f172a;margin-bottom:2px;}}
.card.cli{{background:#eff6ff;border-color:#93c5fd;}}
.card.svc{{background:#f0fdf4;border-color:#86efac;}}
.card.data{{background:#fefce8;border-color:#fde68a;}}
.arrow{{text-align:center;color:#94a3b8;font-size:18px;line-height:.6;margin:-10px 0 4px;}}
.title{{font-size:19px;font-weight:700;margin:0 0 16px;color:#0f172a;}}
.title span{{float:right;font-size:12.5px;font-weight:400;color:#64748b;margin-top:6px;}}
</style></head><body><div class='wrap'>
<div class='title'>房屋租赁管理系统总体架构（分层）<span>Spring Boot 2.5.5 + Vue 2 + WeChat Mini Program + MySQL 8 + Redis 7</span></div>

<div class='layer'>
  <div class='ltag' style='background:#2563eb'>表现层</div>
  <div class='lbody'>
    <div class='card cli'><b>Web 管理端（Vue 2 SPA）</b>Vue Router + Vuex + Element UI + ECharts；按角色（0 租客 / 1 房东 / 2 超管）动态菜单；40+ 页面覆盖房源、申请、合同、账单、报修、评价、热度榜、AI 配置</div>
    <div class='card cli'><b>微信小程序（租客端）</b>原生 WXML/WXSS/JS + Vant Weapp；首页找房、搜索筛选、收藏、预约、合同签署、账单、报修、消息、AI 选房、评价</div>
    <div class='card cli'><b>3D 户型沙盘（H5）</b>hrent-preview3d：户型 JSON 驱动，Web 与小程序 web-view 复用</div>
  </div>
</div>
<div class='arrow'>▼ HTTP / JSON　·　Token 鉴权（JWT）</div>

<div class='layer'>
  <div class='ltag' style='background:#7c3aed'>接入层</div>
  <div class='lbody'>
    <div class='card'><b>Nginx / 静态资源</b>前端构建产物托管、/api 与 /uploads 反向代理、gzip 与缓存</div>
    <div class='card'><b>横切组件</b>鉴权拦截器（Token → 用户/角色）、CORS、统一响应体 {{code,message,data,traceId}}、全局异常处理、操作/调用日志</div>
    <div class='card'><b>OpenAPI / 探针</b>springdoc 接口文档、/health 健康检查、Prometheus 指标</div>
  </div>
</div>
<div class='arrow'>▼</div>

<div class='layer'>
  <div class='ltag' style='background:#16a34a'>业务层</div>
  <div class='lbody'>
    <div class='card svc' style='flex:1.25'><b>存量 REST（/houseResource、/applyRent、/applyView…）</b>房源 CRUD 与审核、看房/租房申请、收藏、消息、用户、字典、菜单、统计</div>
    <div class='card svc' style='flex:1.25'><b>v2 REST（/api/v2/*）</b>房源热度、租约状态机、电子合同、账单计费、押金、报修工单、评价与核验、聊天会话、AI 选房、文件上传</div>
    <div class='card svc'><b>领域能力</b>状态机（租约 / 合同 / 报修）、乐观锁版本、幂等键、计费规则三级解析、AI 三级降级（模型 → 规则 → 兜底）</div>
  </div>
</div>
<div class='arrow'>▼ MyBatis Mapper / RedisTemplate / 本地文件</div>

<div class='layer'>
  <div class='ltag' style='background:#d97706'>数据层</div>
  <div class='lbody'>
    <div class='card data'><b>MySQL 8.0（house_rent）</b>Flyway 30 个版本化迁移；核心 40+ 张表，覆盖用户、房源、申请、租约、合同、账单、押金、报修、评价、聊天、AI 日志</div>
    <div class='card data'><b>Redis 7</b>会话/令牌吊销标记、热榜与筛选缓存、登录限流计数</div>
    <div class='card data'><b>文件存储</b>/uploads 本地目录（可替换对象存储）；房源图片、报修图片、评价图片</div>
  </div>
</div>
<div class='arrow'>▼</div>

<div class='layer'>
  <div class='ltag' style='background:#64748b'>外部服务</div>
  <div class='lbody'>
    <div class='card'><b>微信开放平台</b>wx.login code 换 openid、内容安全检测回调</div>
    <div class='card'><b>大模型服务</b>Ollama（qwen2.5）或 OpenAI 兼容接口（DeepSeek）；不可用时降级为规则推荐</div>
    <div class='card'><b>容器化部署（选做）</b>Docker Compose：mysql + redis + api + web 四服务；一键启动脚本与健康检查</div>
  </div>
</div>
</div></body></html>"""
    shot("fig_arch", HTML, W, H)


# ----------------------------------------------------------------------------
# 图 4 · 核心业务流程图
# ----------------------------------------------------------------------------
def fig_flow():
    W, H = 1200, 750
    p = [f"<rect width='{W}' height='{H}' fill='#ffffff'/>"]
    BW, BH = 300, 62

    def box(cx, cy, title, sub="", kind="step"):
        colors = {"step": ("#eff6ff", "#2563eb"), "judge": ("#fff7ed", "#ea580c"),
                  "term": ("#f0fdf4", "#16a34a"), "data": ("#f5f3ff", "#7c3aed")}
        bg, bd = colors[kind]
        s = [f"<rect x='{cx-BW/2}' y='{cy-BH/2}' width='{BW}' height='{BH}' rx='10' fill='{bg}' stroke='{bd}' stroke-width='1.6'/>"]
        s.append(f"<text x='{cx}' y='{cy-(4 if sub else -5)}' text-anchor='middle' font-size='15' font-weight='700' fill='#0f172a'>{title}</text>")
        if sub:
            s.append(f"<text x='{cx}' y='{cy+16}' text-anchor='middle' font-size='11.5' fill='#475569'>{sub}</text>")
        return "".join(s)

    def arrow(x1, y1, x2, y2, label="", lx=None, ly=None):
        s = (f"<line x1='{x1}' y1='{y1}' x2='{x2}' y2='{y2}' stroke='#475569' stroke-width='1.6' marker-end='url(#ah)'/>")
        if label:
            s += f"<text x='{(lx if lx is not None else (x1+x2)/2)}' y='{(ly if ly is not None else (y1+y2)/2 - 6)}' font-size='12' fill='#334155' text-anchor='middle'>{label}</text>"
        return s

    LX, RX = 330, 850
    rows = [80, 200, 320, 440, 560, 680]
    # 左列：租客侧 1→4，右列：房东/管理侧 5→8，底部回到左列
    # 左列
    p.append(box(LX, rows[0], "① 找房", "首页 / 搜索筛选 / 热度榜 / AI 选房"))
    p.append(box(LX, rows[1], "② 查看房源详情", "图片、价格、地图、评分、已核验徽章"))
    p.append(box(LX, rows[2], "③ 预约看房 / 提交租房申请", "选定看房时间或租期，生成申请单"))
    p.append(box(LX, rows[3], "⑥ 确认并签署电子合同", "待租客确认 → 待房东确认 → 待签署 → 签署", kind="judge"))
    p.append(box(LX, rows[4], "⑦ 查看 / 支付账单", "租金、水电、物业；押金登记与退还", kind="data"))
    p.append(box(LX, rows[5], "⑨ 退租确认", "实际退租日 → 开启 30 天评价窗口", kind="term"))

    # 右列
    p.append(box(RX, rows[0], "④ 房东发布房源", "填写房源信息 → 提交进入审核队列"))
    p.append(box(RX, rows[1], "⑤ 管理端审核房源 / 房东审核申请", "审核通过 → 上架并推送站内消息", kind="judge"))
    p.append(box(RX, rows[2], "合同起草与双方确认", "房东发起合同 → 租客确认 → 房东确认", kind="judge"))
    p.append(box(RX, rows[3], "⑧ 租约生效 · 按计费规则出账", "月租/押金/账单明细，租客支付、房东确认收款", kind="data"))
    p.append(box(RX, rows[4], "租期服务：报修 / 聊天", "工单状态机：创建→接单→上门→完成→验收", kind="data"))
    p.append(box(RX, rows[5], "⑩ 评价房源 / 房东", "1~5 星 + 文字；影响房东信用与展示分", kind="term"))

    # 左列向下箭头
    for i in range(5):
        p.append(arrow(LX, rows[i] + BH / 2, LX, rows[i + 1] - BH / 2 - 2))
    # 左列③ → 右列⑤（申请提交进入审核）
    p.append(f"<path d='M {LX+BW/2} {rows[2]} C 660 {rows[2]} 660 {rows[1]} {RX-BW/2-2} {rows[1]}' fill='none' stroke='#475569' stroke-width='1.6' marker-end='url(#ah)'/>")
    p.append(f"<text x='600' y='{rows[1]+46}' font-size='12' fill='#334155' text-anchor='middle'>提交申请单</text>")
    # 右列④ → ⑤
    p.append(arrow(RX, rows[0] + BH / 2, RX, rows[1] - BH / 2 - 2))
    # 右列⑤ → 合同起草
    p.append(arrow(RX, rows[1] + BH / 2, RX, rows[2] - BH / 2 - 2, "审核通过", RX + 38))
    # 合同起草 → 左列⑥（租客确认签署）
    p.append(f"<path d='M {RX-BW/2} {rows[2]} C 640 {rows[2]} 640 {rows[3]} {LX+BW/2+2} {rows[3]}' fill='none' stroke='#475569' stroke-width='1.6' marker-end='url(#ah)'/>")
    p.append(f"<text x='600' y='{rows[3]-8}' font-size='12' fill='#334155' text-anchor='middle'>发起签署</text>")
    # 左列⑥ → 右列⑧（签署完成生成租约）
    p.append(f"<path d='M {LX+BW/2} {rows[3]} C 560 {rows[3]} 560 {rows[3]} {RX-BW/2-2} {rows[3]}' fill='none' stroke='#475569' stroke-width='1.6' marker-end='url(#ah)'/>")
    p.append(f"<text x='600' y='{rows[3]+18}' font-size='12' fill='#334155' text-anchor='middle'>签署完成生成租约</text>")
    # 右列⑧ → ⑨/租期服务
    p.append(arrow(RX, rows[3] + BH / 2, RX, rows[4] - BH / 2 - 2))
    # 租期服务 → 左列⑦（账单）
    p.append(f"<path d='M {RX-BW/2} {rows[4]} C 640 {rows[4]} 640 {rows[4]} {LX+BW/2+2} {rows[4]}' fill='none' stroke='#475569' stroke-width='1.6' marker-end='url(#ah)'/>")
    p.append(f"<text x='600' y='{rows[4]+18}' font-size='12' fill='#334155' text-anchor='middle'>按月出账</text>")
    # 左列⑦ → ⑨
    p.append(arrow(LX, rows[4] + BH / 2, LX, rows[5] - BH / 2 - 2))
    # ⑨ → ⑩
    p.append(f"<path d='M {LX+BW/2} {rows[5]} C 560 {rows[5]} 560 {rows[5]} {RX-BW/2-2} {rows[5]}' fill='none' stroke='#475569' stroke-width='1.6' marker-end='url(#ah)'/>")
    p.append(f"<text x='600' y='{rows[5]-8}' font-size='12' fill='#334155' text-anchor='middle'>评价（退租后 30 天内）</text>")

    # 分支说明：申请被拒 / 审核不通过
    p.append(f"<rect x='28' y='{rows[1]+90}' width='150' height='52' rx='8' fill='#fef2f2' stroke='#dc2626' stroke-dasharray='4 3'/>")
    p.append(f"<text x='103' y='{rows[1]+112}' text-anchor='middle' font-size='12.5' fill='#991b1b'>申请被拒 / 审核不通过</text>")
    p.append(f"<text x='103' y='{rows[1]+130}' text-anchor='middle' font-size='11.5' fill='#b91c1c'>状态置为拒绝并通知申请人</text>")
    p.append(f"<path d='M {LX-BW/2} {rows[1]+40} C 200 {rows[1]+40} 200 {rows[2]-20} {LX-BW/2} {rows[2]-16}' fill='none' stroke='#dc2626' stroke-width='1.2' stroke-dasharray='4 3'/>")

    # 标题与图例
    p.append(f"<text x='30' y='32' font-size='18' font-weight='700' fill='#0f172a'>房屋租赁核心业务流程图（找房 → 预约/申请 → 合同 → 租约/账单 → 退租 → 评价）</text>")
    p.append(f"<text x='{W-30}' y='32' text-anchor='end' font-size='12' fill='#64748b'>虚线：异常分支</text>")

    defs = ("<defs><marker id='ah' markerWidth='9' markerHeight='9' refX='7.5' refY='4.5' orient='auto'>"
            "<path d='M0,0 L9,4.5 L0,9 z' fill='#475569'/></marker></defs>")
    svg = f"<svg xmlns='http://www.w3.org/2000/svg' width='{W}' height='{H}' viewBox='0 0 {W} {H}'>{defs}" + "".join(p) + "</svg>"
    shot("fig_flow", svg_page(svg, W, H), W, H)


if __name__ == "__main__":
    fig_usecase()
    fig_er()
    fig_arch()
    fig_flow()
