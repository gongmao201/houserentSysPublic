#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""数据库自检与自动初始化（start.sh / start.cmd 共用唯一实现）。

为什么用 Python 而不是 bash/PS 各写一份：两个平台脚本各自实现同一套
「库是否存在 / 表是否齐全 / 数据是否完整」的判定，阈值必然会漂移，
出问题时很难判断哪一份在说谎。这里只留一份逻辑，两端都调用它。

子命令：
  preflight   启动前：确认数据库（SCHEMA）存在，不存在则尝试创建
  seed        启动后：检查表与演示数据完整性，缺失则幂等补齐
  status      只检查不修改

设计约束：
  1. 建表交给应用内的 Flyway。迁移脚本含 ALTER TABLE，重复执行会抛错，
     所以本脚本绝不自己跑 migration，只负责「建空库」与「灌演示数据」。
  2. 所有写入幂等：种子 SQL 用固定前缀 ID + ON DUPLICATE KEY UPDATE。
  3. 检测失败不阻塞启动：可能库本身是好的，只是本机缺 mysql 客户端。
     这种情形打印手工步骤后返回 0，把决定权交回启动脚本。

退出码：
  0  已就绪 / 已成功写入 / 无法检测（已打印指引）
  3  检测到数据库不可用且无法自动修复（已打印指引）
"""

import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEED_DIR = os.path.join(ROOT, 'hrent-api', 'src', 'main', 'resources', 'db', 'seed')
MIGRATION_DIR = os.path.join(ROOT, 'hrent-api', 'src', 'main', 'resources', 'db', 'migration')


def _color():
    if os.name == 'nt' or not sys.stdout.isatty():
        return dict(info='', ok='', warn='', err='', rst='')
    return dict(info='\033[36m', ok='\033[32m', warn='\033[33m', err='\033[31m', rst='\033[0m')


C = _color()


def info(msg):
    print('%s[db]%s %s' % (C['info'], C['rst'], msg), flush=True)


def ok(msg):
    print('%s[db]%s %s' % (C['ok'], C['rst'], msg), flush=True)


def warn(msg):
    print('%s[db]%s %s' % (C['warn'], C['rst'], msg), file=sys.stderr, flush=True)


def err(msg):
    print('%s[db]%s %s' % (C['err'], C['rst'], msg), file=sys.stderr, flush=True)


# ---------------------------------------------------------------------------
# 连接参数：解析 JDBC URL，与 application.yml 的默认值保持一致
# ---------------------------------------------------------------------------
def parse_db_url():
    url = os.environ.get('DB_URL', '').strip()
    if not url:
        url = 'jdbc:mysql://localhost:3306/house_rent'
    rest = url[len('jdbc:mysql://'):] if url.startswith('jdbc:mysql://') else url
    rest = rest.split('?')[0]
    if '/' in rest:
        hostport, name = rest.split('/', 1)
        name = name.split('/')[0]
    else:
        hostport, name = rest, 'house_rent'
    host, _, port = hostport.partition(':')
    return dict(host=host or 'localhost',
                port=port or '3306',
                name=name or 'house_rent',
                user=os.environ.get('DB_USERNAME') or 'root',
                password=os.environ.get('DB_PASSWORD') or '')


# ---------------------------------------------------------------------------
# 定位 mysql 客户端
# ---------------------------------------------------------------------------
def find_mysql():
    explicit = os.environ.get('MYSQL_BIN', '')
    if explicit and os.path.isfile(explicit):
        return explicit
    for name in ('mysql', 'mariadb'):
        for d in os.environ.get('PATH', '').split(os.pathsep):
            cand = os.path.join(d, name)
            if os.path.isfile(cand) or os.path.isfile(cand + '.exe'):
                return cand
            if os.path.isfile(cand + '.exe'):
                return cand + '.exe'
    candidates = [
        r'D:\mysql\MySQL Server 8.0\bin\mysql.exe',
        r'C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe',
        r'C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe',
        r'C:\Program Files\MySQL\MySQL Server 5.7\bin\mysql.exe',
        '/usr/local/mysql/bin/mysql',
        '/opt/homebrew/bin/mysql',
        '/usr/bin/mysql',
    ]
    for cand in candidates:
        if os.path.isfile(cand):
            return cand
    # Windows 上 D 盘可能是任意盘符，兜底扫一遍常见前缀
    if os.name == 'nt':
        for drive in 'CDEFG':
            for ver in ('8.0', '8.4', '5.7'):
                cand = '%s:\\mysql\\MySQL Server %s\\bin\\mysql.exe' % (drive, ver)
                if os.path.isfile(cand):
                    return cand
    return ''


def mysql_args(cfg, db=None):
    args = [MYSQL_BIN, '-h', cfg['host'], '-P', str(cfg['port']), '-u', cfg['user'],
            '--default-character-set=utf8mb4']
    if db:
        args.append(db)
    return args


def mysql_query(cfg, sql, db=None):
    """执行查询，返回 stdout（失败返回 None）。"""
    env = dict(os.environ)
    env['MYSQL_PWD'] = cfg['password']       # 避免密码出现在命令行/进程列表
    cmd = mysql_args(cfg, db) + ['-N', '-B', '-e', sql]
    try:
        proc = subprocess.run(cmd, env=env, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, timeout=30)
    except (OSError, subprocess.SubprocessError):
        return None
    if proc.returncode != 0:
        return None
    return proc.stdout.decode('utf-8', 'replace').strip()


def mysql_file(cfg, path, db):
    """执行 SQL 文件，返回 (是否成功, 输出)。"""
    env = dict(os.environ)
    env['MYSQL_PWD'] = cfg['password']
    cmd = mysql_args(cfg, db)
    try:
        with open(path, 'rb') as fh:
            proc = subprocess.run(cmd, env=env, stdin=fh, stdout=subprocess.PIPE,
                                  stderr=subprocess.STDOUT, timeout=300)
    except (OSError, subprocess.SubprocessError) as e:
        return False, str(e)
    out = proc.stdout.decode('utf-8', 'replace')
    return proc.returncode == 0 and 'ERROR' not in out, out


# ---------------------------------------------------------------------------
# 手工指引
# ---------------------------------------------------------------------------
def print_manual_steps(cfg, reason):
    err('数据库自动初始化失败：%s' % reason)
    pwd_state = '已设置' if cfg['password'] else '未设置'
    print('''
  当前连接参数（来自 .env / 环境变量）
    主机 : {host}:{port}
    库名 : {name}
    账号 : {user}
    密码 : {pwd}

  请按顺序手工处理，任一步成功后重新运行启动脚本即可：

  1) 确认 MySQL 已启动并可用
       mysql -h {host} -P {port} -u {user} -p -e "SELECT VERSION();"
     若提示“无法连接”，先启动 MySQL 服务：
       Windows : net start MySQL80        （或 服务管理器 → MySQL80 → 启动）
       macOS   : brew services start mysql
       Linux   : sudo systemctl start mysqld

  2) 创建数据库（utf8mb4，库名必须一字不差）
       mysql -h {host} -P {port} -u {user} -p \\
         -e "CREATE DATABASE IF NOT EXISTS `{name}` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;"

  3) 确认账号有该库权限（否则应用启动会报 Access denied）
       mysql -h {host} -P {port} -u {user} -p \\
         -e "GRANT ALL PRIVILEGES ON `{name}`.* TO '{user}'@'%'; FLUSH PRIVILEGES;"

  4) 把连接信息写进项目根目录的 .env（没有就复制 .env.example）
       DB_URL=jdbc:mysql://{host}:{port}/{name}?useUnicode=true&characterEncoding=utf8&serverTimezone=Asia/Shanghai&useSSL=false&allowPublicKeyRetrieval=true
       DB_USERNAME={user}
       DB_PASSWORD=你的密码

  5) 重新启动：./start.sh（Windows 双击 start.cmd）

  说明：数据表由应用启动时的 Flyway 自动创建（首次启动建 38 张表），
        演示数据由本脚本在启动后自动灌入，不需要手工执行任何 SQL。
'''.format(host=cfg['host'], port=cfg['port'], name=cfg['name'],
           user=cfg['user'], pwd=pwd_state))
    return 3


# ---------------------------------------------------------------------------
# 完整性判定
# ---------------------------------------------------------------------------
# 关键表最小行数：低于阈值即视为「数据不完整」
BASE_REQUIREMENTS = [('sys_user', 5), ('hrent_house_resource', 10),
                     ('hrent_house_renting', 5), ('hrent_rent', 10)]
# 扩展演示数据（seed_demo_extra.sql 提供）
EXTRA_REQUIREMENTS = [('hrent_collection', 5), ('hrent_apply_view', 5),
                      ('hrent_apply_rent', 5), ('repair_order', 5),
                      ('sys_message', 10), ('lease_contract', 5)]


def expected_tables():
    """从迁移脚本提取期望表清单，自动跟随迁移更新，不写死。"""
    names = set()
    if not os.path.isdir(MIGRATION_DIR):
        return names
    pat = re.compile(r'CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+`?([A-Za-z0-9_]+)`?', re.I)
    for f in sorted(os.listdir(MIGRATION_DIR)):
        if not f.endswith('.sql'):
            continue
        with open(os.path.join(MIGRATION_DIR, f), encoding='utf-8', errors='ignore') as fh:
            names.update(m.group(1).lower() for m in pat.finditer(fh.read()))
    return names


def existing_tables(cfg):
    out = mysql_query(cfg, "SELECT table_name FROM information_schema.tables "
                           "WHERE table_schema='%s'" % cfg['name'])
    if out is None:
        return None
    return {line.strip().lower() for line in out.splitlines() if line.strip()}


def missing_tables(cfg):
    exp = expected_tables()
    cur = existing_tables(cfg)
    if cur is None:
        return None
    return sorted(exp - cur)


def count_rows(cfg, table):
    out = mysql_query(cfg, 'SELECT COUNT(*) FROM `%s`' % table, cfg['name'])
    try:
        return int(out)
    except (TypeError, ValueError):
        return None


def check_data(cfg, requirements):
    """返回未达标的项：[(表名, 实际, 要求)]"""
    missing = []
    for table, minimum in requirements:
        n = count_rows(cfg, table)
        if n is None:
            missing.append((table, '不可读', minimum))
        elif n < minimum:
            missing.append((table, n, minimum))
    return missing


def fmt_missing(items):
    return '，'.join('%s(%s<%s)' % (t, n, m) for t, n, m in items)


# ---------------------------------------------------------------------------
# 子命令
# ---------------------------------------------------------------------------
def cmd_preflight():
    cfg = parse_db_url()
    global MYSQL_BIN
    if not MYSQL_BIN:
        warn('未找到 mysql 客户端，跳过数据库存在性检查')
        warn('如需自动建库，请把 mysql 加入 PATH，或设置 MYSQL_BIN=/path/to/mysql')
        print_manual_steps(cfg, '缺少 mysql 客户端，无法自动检查/建库')
        return 0

    if mysql_query(cfg, 'SELECT 1') is None:
        return print_manual_steps(cfg, '无法连接 MySQL（%s:%s）' % (cfg['host'], cfg['port']))

    if mysql_query(cfg, "SELECT COUNT(*) FROM information_schema.SCHEMATA "
                        "WHERE SCHEMA_NAME='%s'" % cfg['name']) == '1':
        ok('数据库 %s 已存在（%s:%s）' % (cfg['name'], cfg['host'], cfg['port']))
        return 0

    info('数据库 %s 不存在，尝试创建…' % cfg['name'])
    mysql_query(cfg, 'CREATE DATABASE IF NOT EXISTS `%s` DEFAULT CHARACTER SET utf8mb4 '
                     'COLLATE utf8mb4_general_ci' % cfg['name'], None)
    if mysql_query(cfg, "SELECT COUNT(*) FROM information_schema.SCHEMATA "
                        "WHERE SCHEMA_NAME='%s'" % cfg['name']) == '1':
        ok('数据库 %s 创建成功（utf8mb4）；数据表将由 Flyway 在启动时创建' % cfg['name'])
        return 0
    return print_manual_steps(cfg, '无权限创建数据库')


def cmd_seed():
    cfg = parse_db_url()
    global MYSQL_BIN
    if not MYSQL_BIN:
        warn('未找到 mysql 客户端，跳过演示数据检查')
        print_manual_steps(cfg, '缺少 mysql 客户端，无法自动灌入数据')
        return 0

    if mysql_query(cfg, 'SELECT 1') is None:
        return print_manual_steps(cfg, '无法连接 MySQL（%s:%s）' % (cfg['host'], cfg['port']))

    if mysql_query(cfg, "SELECT COUNT(*) FROM information_schema.SCHEMATA "
                        "WHERE SCHEMA_NAME='%s'" % cfg['name']) != '1':
        return print_manual_steps(cfg, '数据库 %s 不存在' % cfg['name'])

    mt = missing_tables(cfg)
    if mt is None:
        return print_manual_steps(cfg, '无法读取表清单')
    if mt:
        warn('数据库缺少表：%s' % ' '.join(mt))
        warn('表由应用启动时的 Flyway 创建。若首次启动已失败，请看 logs/hrent.log 中的 Flyway 报错。')
        return 0

    base_missing = check_data(cfg, BASE_REQUIREMENTS)
    extra_missing = check_data(cfg, EXTRA_REQUIREMENTS)

    if not base_missing and not extra_missing:
        ok('演示数据完整，跳过写入')
        return 0

    if base_missing:
        info('基础数据不足（%s），执行 seed_dev.sql…' % fmt_missing(base_missing))
        good, out = mysql_file(cfg, os.path.join(SEED_DIR, 'seed_dev.sql'), cfg['name'])
        if not good:
            err('seed_dev.sql 执行失败：%s' % '\n'.join(
                [l for l in out.splitlines() if 'ERROR' in l][:3]))
            return print_manual_steps(cfg, '基础种子数据写入失败')
        ok('基础种子数据已写入（60 房源 / 41 租约 / 90 租金 / 360 明细）')

    if extra_missing:
        info('演示数据不足（%s），执行 seed_demo_extra.sql…' % fmt_missing(extra_missing))
        good, out = mysql_file(cfg, os.path.join(SEED_DIR, 'seed_demo_extra.sql'), cfg['name'])
        if not good:
            err('seed_demo_extra.sql 执行失败：%s' % '\n'.join(
                [l for l in out.splitlines() if 'ERROR' in l][:3]))
            return print_manual_steps(cfg, '演示数据写入失败')
        ok('演示数据已写入（报修 / 收藏 / 申请 / 消息 / 合同 / 账单流水）')

    after = check_data(cfg, BASE_REQUIREMENTS + EXTRA_REQUIREMENTS)
    if after:
        warn('写入后仍有缺口：%s' % fmt_missing(after))
        return 0
    ok('演示数据校验通过')
    return 0


def cmd_status():
    cfg = parse_db_url()
    global MYSQL_BIN
    if not MYSQL_BIN:
        warn('未找到 mysql 客户端，无法检查')
        return 0
    if mysql_query(cfg, 'SELECT 1') is None:
        return print_manual_steps(cfg, '无法连接 MySQL（%s:%s）' % (cfg['host'], cfg['port']))
    if mysql_query(cfg, "SELECT COUNT(*) FROM information_schema.SCHEMATA "
                        "WHERE SCHEMA_NAME='%s'" % cfg['name']) != '1':
        info('数据库 %s 不存在（首次启动会自动创建）' % cfg['name'])
        return 0

    mt = missing_tables(cfg)
    if mt:
        info('缺表：%s（应用启动时 Flyway 会自动创建）' % ' '.join(mt))
    else:
        ok('表结构完整（%d 张）' % len(expected_tables()))

    base_missing = check_data(cfg, BASE_REQUIREMENTS)
    extra_missing = check_data(cfg, EXTRA_REQUIREMENTS)
    if base_missing:
        info('基础数据不足：%s' % fmt_missing(base_missing))
    else:
        ok('基础数据完整')
    if extra_missing:
        info('演示数据不足：%s' % fmt_missing(extra_missing))
    else:
        ok('演示数据完整')
    return 0


MYSQL_BIN = ''

def main():
    global MYSQL_BIN
    MYSQL_BIN = find_mysql()
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'status'
    table = {'preflight': cmd_preflight, 'seed': cmd_seed, 'status': cmd_status}
    if cmd not in table:
        err('未知子命令：%s（可用：preflight | seed | status）' % cmd)
        return 2
    return table[cmd]()


if __name__ == '__main__':
    sys.exit(main())
