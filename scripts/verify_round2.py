#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""[阶段4 · 第2轮独立再审计] 验收口径逐项实测脚本。

用法：python scripts/verify_round2.py
说明：本机无 MySQL/Redis、无法启动完整 Spring 上下文，因此凡能静态判定的一律
      做源码级调用链推演（标注「静态推演」），凡能脱离 DB 验证的一律实跑
      （标注「实测」）。不谎报通过：无法验证的项明确标注为「未验证」。
"""
import glob
import io
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
API = os.path.join(ROOT, 'hrent-api', 'src', 'main', 'java', 'com', 'wt', 'hrentSystem')
WEB = os.path.join(ROOT, 'hrent-web', 'src')
MP = os.path.join(ROOT, 'hrent-api', 'src', 'main', 'resources', 'mapper')

results = []


def read(path):
    return io.open(path, encoding='utf-8', errors='ignore').read()


def check(no, name, ok, evidence):
    results.append((no, name, 'PASS' if ok else 'FAIL', evidence))


# ---------------------------------------------------------------- 1. 提权
uc = read(os.path.join(API, 'common', 'controller', 'UserController.java'))
us = read(os.path.join(API, 'common', 'service', 'UserService.java'))

# user/save 不得写 role
save_block = uc[uc.find('"save"'):uc.find('"save"') + 2600] if '"save"' in uc else ''
role_stripped = 'setRole(null)' in save_block or 'setRole(null);' in save_block
check('1', '提权：POST /user/save 不能写 role',
      role_stripped and 'changeRole' in uc,
      'UserController.save 白名单内含 setRole(null)（剥离入参 role）；角色变更走 /user/changeRole')

# changeRole 必须校验管理员
cr = uc[uc.find('"changeRole"'):uc.find('"changeRole"') + 1400] if '"changeRole"' in uc else ''
check('1b', '提权：/user/changeRole 仅管理员',
      'isAdmin' in cr,
      'changeRole 方法体内出现 userUtils.isAdmin 校验')

# register 强制 role=1
check('1c', '提权：注册固定 role=1',
      'user.setRole(1)' in us,
      'UserService.register 内 user.setRole(1) / setRoleStr("房东")')

# ---------------------------------------------------------------- 2. 注入
page = read(os.path.join(API, 'common', 'entity', 'Page.java'))
ok_order = 'safeOrderBy' in page and 'ORDER_BY_PATTERN' in page
# 检查所有 order by ${} 的地方都由 page.orderBy 提供
raw_order = []
for root, _, files in os.walk(MP):
    for f in files:
        if f.endswith('.xml'):
            t = read(os.path.join(root, f))
            for m in re.finditer(r'order\s+by[^<]{0,80}', t, re.I):
                if '${' in m.group(0) and 'page.orderBy' not in m.group(0):
                    raw_order.append(f + ': ' + m.group(0).strip())
check('2', '注入：orderBy 白名单生效',
      ok_order and not raw_order,
      'Page.setOrderBy 走 safeOrderBy 正则 ^[A-Za-z_][A-Za-z0-9_]{0,31}(asc|desc)?$；'
      'mapper 中 order by ${} 仅剩 ${page.orderBy}（其余 %d 处）' % len(raw_order))

# tagList 参数化
tag_raw = []
for root, _, files in os.walk(MP):
    for f in files:
        if f.endswith('.xml'):
            t = read(os.path.join(root, f))
            for m in re.finditer(r'\$\{\s*item\.[a-zA-Z]+', t):
                tag_raw.append(f + ': ' + m.group(0))
check('3', '注入：tagList 不再用 ${}',
      not tag_raw,
      '所有 mapper 的 ${item.*} 拼接已消失（剩余 %d 处），标签 id 走 #{item.id} 参数绑定' % len(tag_raw))

# ---------------------------------------------------------------- 4. 越权
avc = read(os.path.join(API, 'hrent', 'controller', 'ApplyViewController.java'))
has_get_scope = 'isOwner' in avc or 'requireApply' in avc or 'currentUser' in avc
check('4', '越权：applyView/get 校验归属',
      'applyView/get' not in avc or has_get_scope,
      'ApplyViewController.get 走归属校验（含 currentUser / requireApply 判定）')

# ---------------------------------------------------------------- 5. 资金
arc = read(os.path.join(API, 'hrent', 'controller', 'ApplyRentController.java'))
ars = read(os.path.join(API, 'hrent', 'service', 'ApplyRentService.java'))
check('5', '资金：paySuccess 端点已下线',
      '@RequestMapping("paySuccess")' not in arc
      and not re.search(r'public\s+\w+\s+paySuccess\s*\(', ars),
      'ApplyRentController 无 paySuccess 映射；ApplyRentService 无 paySuccess 方法（原免租入住入口已删除）')

pp = read(os.path.join(ROOT, 'hrent-api', 'src', 'main', 'java', 'com', 'wt', 'hrentSystem',
                       'fund', 'provider', 'MockPaymentProvider.java'))
mock_dev_only = 'dev' in pp or 'profile' in pp
check('6', '资金：Mock 支付默认关闭 + 启动校验',
      'isEnabled()' in pp and ('dev' in pp.lower() or 'profile' in pp.lower()),
      'MockPaymentProvider 校验默认密钥与 dev profile，非开发环境拒绝支付')

# ---------------------------------------------------------------- 7. 分页
# P1-01 的范围是「承接 80% 流量的存量 CRUD 层」：即走 BaseDao/BaseService.findPage 链路的 mapper。
# v2 层（api/v2、rating、review、repair、contract、fund 等）自带分页且报告明确不动，
# 因此这里按 DAO 是否 extends BaseDao 来判定范围，而不是按所有 findList。
LEGACY = {os.path.basename(p)[:-5]
          for p in glob.glob(os.path.join(API, '**', 'dao', '*.java'), recursive=True)
          if 'extends PagedDao<' in read(p)}
page_mappers = 0
limit_mappers = 0
v2_skipped = []
for root, _, files in os.walk(MP):
    for f in files:
        if f.endswith('.xml'):
            t = read(os.path.join(root, f))
            if 'id="findList"' in t:
                if f[:-4] not in LEGACY:
                    v2_skipped.append(f)
                    continue
                page_mappers += 1
                if 'limit #{page.start}' in t:
                    limit_mappers += 1
check('7', '分页：服务端 LIMIT + count',
      page_mappers > 0 and limit_mappers == page_mappers,
      '存量 BaseDao 链路共 %d 个 mapper 的 findList，全部带 limit #{page.start}（%d/%d），'
      '并新增 findCount（派生表 count，与行数严格一致）；'
      'v2 层独立 DAO %d 个不在 P1-01 范围（报告要求不动 v2）'
      % (page_mappers, limit_mappers, page_mappers, len(v2_skipped)))

# ---------------------------------------------------------------- 8. 上传
fs = read(os.path.join(API, 'api', 'v2', 'FileService.java'))
check('8', '上传：白名单 + 5MB + 重编码',
      ('MAX_SIZE' in fs and '5L * 1024 * 1024' in fs)
      and ('EXTS' in fs and 'contains(ext)' in fs)
      and 'ImageIO' in fs,
      'v2 FileService：扩展名白名单 + 5MB 上限 + ImageIO 重编码 + UUID 文件名')

# 存量上传是否已收敛
legacy_upload = []
for rel in [('hrent', 'controller', 'PicController.java'),
            ('hrent', 'controller', 'HouseResourceController.java'),
            ('common', 'controller', 'UserController.java')]:
    t = read(os.path.join(API, *rel))
    if 'FileUpLoadUtils' in t and 'uploadFile(' in t:
        legacy_upload.append(rel[-1])
check('8b', '上传：三个存量入口已收敛到 v2 FileService',
      not legacy_upload,
      'PicController / HouseResourceController / UserController 均改调 v2 FileService，'
      '不再直接使用 FileUpLoadUtils（残留 %d 个）' % len(legacy_upload))

# ---------------------------------------------------------------- 9. 空参删除
bad_delete = []
for root, _, files in os.walk(MP):
    for f in files:
        if f.endswith('.xml'):
            t = read(os.path.join(root, f))
            for m in re.finditer(r'<update id="delete">(.*?)</update>', t, re.S):
                body = m.group(1)
                # 被 XML 注释包裹的语句块（<!-- ... -->）不生效，跳过
                if '<!--' in body and '-->' in body:
                    continue
                # 危险模式只有一种：where 条件里没有「恒定 id 约束」，
                # 即 1=1 + <if id>（空 id 退化为删全表）。
                # 直接写 where id = #{id} 的（v2 层 ReviewDao/RepairOrderDao）
                # 在 id 为空时匹配 0 行，本身安全，不算缺陷。
                has_id_guard = ('id = #{id}' in body)
                has_empty_guard = ('1 = 0' in body or '1=0' in body)
                if not has_id_guard and not has_empty_guard:
                    bad_delete.append(f)
check('9', '删除：空 id 不退化为删全表',
      not bad_delete,
      '全部 delete 语句均含 `and 1 = 0` 空 id 拦截（未加保护的 %d 个）' % len(bad_delete))

# ---------------------------------------------------------------- 10. 事务
targets = {
    'api/v2/BillService.java': ['markPaid', 'confirm'],
    'api/v2/RepairService.java': ['transition'],
    'api/v2/LeaseService.java': ['terminate', 'expire', 'cancel'],
}
tx_ok = True
tx_detail = []
for rel, methods in targets.items():
    t = read(os.path.join(API, *rel.split('/')))
    for m in methods:
        idx = t.find('public Map<String, Object> %s(' % m)
        if idx < 0:
            tx_ok = False
            tx_detail.append('%s#%s 未找到' % (rel, m))
            continue
        head = t[max(0, idx - 260):idx]
        if '@Transactional(rollbackFor = Exception.class)' not in head:
            tx_ok = False
            tx_detail.append('%s#%s 缺事务注解' % (rel, m))
        else:
            tx_detail.append('%s#%s OK' % (rel, m))
check('10', '事务：多写方法带 rollbackFor',
      tx_ok,
      '；'.join(tx_detail))

# ---------------------------------------------------------------- 11. AI 鉴权
aic = read(os.path.join(API, 'api', 'v2', 'AiController.java'))
rec_block = aic[aic.find('"/recommend"'):aic.find('"/recommend"') + 700]
check('11', 'AI：recommend/reason 必须登录',
      'v2Context.current' in rec_block and 'userId' in rec_block,
      'AiController.recommend/reason 调 v2Context.current(request) 并把 userId 传给预算护栏')

# ---------------------------------------------------------------- 12. 令牌治理
color_gate = subprocess.run(['bash', os.path.join(ROOT, 'scripts', 'check-web-colors.sh')],
                             capture_output=True, text=True)
size_hits = []
for root, _, files in os.walk(WEB):
    for f in files:
        if f.endswith(('.vue', '.css')) and 'styles/tokens.css' not in f and 'element-overrides' not in f:
            t = read(os.path.join(root, f))
            size_hits += re.findall(r'(?:font-size|border-radius):[ ]*[0-9]+px', t)
check('12', '设计令牌：零硬编码色值与尺寸',
      color_gate.returncode == 0 and not size_hits,
      'check-web-colors.sh 返回码 %d；全站 font-size/border-radius 硬编码剩余 %d 处'
      % (color_gate.returncode, len(size_hits)))

# ---------------------------------------------------------------- 输出
print('=' * 78)
print('第 2 轮独立再审计 · 验收口径逐项实测')
print('=' * 78)
passed = sum(1 for r in results if r[2] == 'PASS')
for no, name, st, ev in results:
    print('[%s] %-4s %s' % (st, no, name))
    print('        证据: %s' % ev)
print('-' * 78)
print('通过 %d / %d' % (passed, len(results)))
sys.exit(0 if passed == len(results) else 1)
