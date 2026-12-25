# =============================================================================
# 房屋租赁管理系统 · 环境自检
#
#   pwsh -File scripts/check-env.ps1          # 人读
#   pwsh -File scripts/check-env.ps1 -Json    # 机器读（给启动脚本/CI 用）
#
# 目的：换机器、空白环境、缺组件时，一条命令说清「缺什么、怎么补」，
#       而不是让人对着 504 猜。只读，不改任何东西。
# 退出码：0 全通过（允许 WARN）；1 有 FAIL。
# =============================================================================
param([switch]$Json)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$results = New-Object System.Collections.ArrayList

function Add-Result($name, $state, $detail, $fix) {
    [void]$results.Add([pscustomobject]@{ Name = $name; State = $state; Detail = $detail; Fix = $fix })
}

function Test-Tcp($h, $p, $ms) {
    try {
        $c = New-Object System.Net.Sockets.TcpClient
        $iar = $c.BeginConnect($h, [int]$p, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne($ms)) { $c.Close(); return $false }
        $c.EndConnect($iar) | Out-Null
        $c.Close()
        return $true
    } catch { return $false }
}

# ---------- 1. 运行时 ----------
$javaOk = $false
$javaVer = ''
if (Get-Command java -ErrorAction SilentlyContinue) {
    $out = & java -version 2>&1 | Out-String
    if ($out -match 'version "(\d+)(\.(\d+))?') {
        $major = [int]$Matches[1]
        if ($major -eq 1 -and $Matches[3]) { $major = [int]$Matches[3] }
        $javaVer = "major=$major"
        $javaOk = $major -ge 17
        if ($javaOk) { Add-Result 'JDK' 'OK' "版本 $major（要求 ≥17）" '' }
        else { Add-Result 'JDK' 'FAIL' "版本 $major，低于 17" '装 JDK 17（本仓库按 17 编译），并确认 JAVA_HOME 指向它' }
    } else {
        Add-Result 'JDK' 'WARN' 'java 存在但版本识别失败' '手动执行 java -version 确认 ≥17'
    }
} else {
    Add-Result 'JDK' 'FAIL' 'PATH 里没有 java' '安装 JDK 17 并加入 PATH'
}

if (-not (Test-Path 'hrent-api\target\hrent-0.0.1-SNAPSHOT.jar')) {
    if (Get-Command mvn -ErrorAction SilentlyContinue) {
        Add-Result 'Maven' 'OK' 'jar 未构建，但 mvn 可用（start.cmd 会自动构建）' ''
    } else {
        Add-Result 'Maven' 'FAIL' 'jar 未构建且没有 mvn' '装 Maven，或把已构建的 jar 拷到 hrent-api\target\'
    }
}

$distExists = Test-Path 'hrent-web\dist\index.html'
if ($distExists) {
    Add-Result '前端产物' 'OK' 'hrent-web\dist 已存在，可用单进程模式' ''
    # 产物里若还留着占位符，说明构建时没拿到 VUE_APP_QQMAP_KEY，
    # 页面会报“key格式错误 / 鉴权失败”，必须重新 build-web 而不是重启后端。
    $phHit = Select-String -Path 'hrent-web\dist\static\js\*.js' -Pattern 'YOUR_QQMAP_KEY' -SimpleMatch -List -ErrorAction SilentlyContinue
    if ($phHit) {
        Add-Result '地图 key 注入' 'WARN' 'dist 中仍是占位符 <YOUR_QQMAP_KEY>' '确认 .env 有 VUE_APP_QQMAP_KEY，然后 start.cmd build-web'
    } else {
        Add-Result '地图 key 注入' 'OK' 'dist 中无占位符' ''
    }
} else {
    if (Get-Command node -ErrorAction SilentlyContinue) {
        Add-Result '前端产物' 'WARN' 'dist 不存在，但 node 可用' '执行 start.cmd build-web（约 2-3 分钟）后再 start'
    } else {
        Add-Result '前端产物' 'FAIL' 'dist 不存在且没有 node' '装 Node 18/20，然后 start.cmd build-web'
    }
}

# ---------- 2. 配置 ----------
$envMap = @{}
if (Test-Path '.env') {
    Get-Content '.env' | Where-Object { $_ -match '^[A-Za-z_][A-Za-z0-9_]*=' } | ForEach-Object {
        $kv = $_.Split('=', 2); $envMap[$kv[0]] = $kv[1]
    }
    Add-Result '.env' 'OK' '存在' ''
} else {
    Add-Result '.env' 'FAIL' '缺少 .env' 'copy .env.example .env，填 DB_* 与 TOKEN_SECRET'
}

$missing = @()
foreach ($k in @('DB_URL', 'DB_USERNAME', 'DB_PASSWORD', 'TOKEN_SECRET')) {
    if (-not $envMap.ContainsKey($k) -or [string]::IsNullOrWhiteSpace($envMap[$k])) { $missing += $k }
}
if ($missing.Count -eq 0) { Add-Result '必填配置' 'OK' 'DB_URL/DB_USERNAME/DB_PASSWORD/TOKEN_SECRET 均已填' '' }
else { Add-Result '必填配置' 'FAIL' ('缺 ' + ($missing -join '、')) '在 .env 补齐；TOKEN_SECRET 至少 32 字符随机串' }

# [A-S1] TOKEN_SECRET 只判「有没有」不够：照抄 .env.example 的 change-me-32 也是已填，
# 但那是公开仓库里的值，任何人都能离线伪造 token。这里与后端 TokenSettings 同一口径：
# 空值 / 占位符 / 弱口令黑名单 / 长度不足 32 字节 一律 FAIL。
$tokenSecret = [string]$envMap['TOKEN_SECRET']
if (-not [string]::IsNullOrWhiteSpace($tokenSecret)) {
    $weakPatterns = @('change-me', 'change_me', 'changeme', 'replace-me', 'your-secret',
                      'your_secret', 'placeholder', 'example', 'secret123', 'password', '<set_via_env')
    $hit = @($weakPatterns | Where-Object { $tokenSecret.ToLowerInvariant().Contains($_) })
    if ($hit.Count -gt 0) {
        Add-Result 'JWT 密钥' 'FAIL' ('TOKEN_SECRET 命中占位/弱口令：' + ($hit -join '、')) `
            '换成 openssl rand -base64 32 的输出；后端已改为直接拒启（A-S1）'
    } elseif ($tokenSecret.Trim().Length -lt 32) {
        Add-Result 'JWT 密钥' 'FAIL' ('TOKEN_SECRET 仅 ' + $tokenSecret.Trim().Length + ' 字符，短于 32 字节下限') `
            '换成 openssl rand -base64 32 的输出；后端非 dev profile 会拒启（A-S1）'
    } else {
        Add-Result 'JWT 密钥' 'OK' 'TOKEN_SECRET 长度 ' + $tokenSecret.Trim().Length + ' 且非占位值' ''
    }
}

$optEmpty = @()
foreach ($k in @('HRENT_PUBLIC_HOST', 'VUE_APP_QQMAP_KEY', 'WECHAT_APP_ID')) {
    if (-not $envMap.ContainsKey($k) -or [string]::IsNullOrWhiteSpace($envMap[$k])) { $optEmpty += $k }
}
if ($optEmpty.Count -gt 0) {
    Add-Result '可选配置' 'WARN' ('未设置：' + ($optEmpty -join '、')) '本机单人开发可忽略；别人要访问你的图片/地图/小程序时必须补'
} else {
    Add-Result '可选配置' 'OK' '对外地址、地图 key、小程序 appid 均已设置' ''
}

# ---------- 3. 数据库 ----------
$dbHost = '127.0.0.1'; $dbPort = 3306; $dbName = 'house_rent'
if ($envMap.ContainsKey('DB_URL')) {
    if ($envMap['DB_URL'] -match '//([^/:]+):(\d+)/([^?]+)') {
        $dbHost = $Matches[1]; $dbPort = [int]$Matches[2]; $dbName = $Matches[3]
    } elseif ($envMap['DB_URL'] -match '//([^/:?]+)/([^?]+)') {
        $dbHost = $Matches[1]; $dbName = $Matches[2]
    }
}
if (Test-Tcp $dbHost $dbPort 1500) {
    Add-Result '数据库端口' 'OK' "$dbHost`:$dbPort 可连接" ''
} else {
    Add-Result '数据库端口' 'FAIL' "$dbHost`:$dbPort 连不上" "启动 MySQL（net start MySQL80）或改 .env 的 DB_URL；库不存在时先 CREATE DATABASE $dbName"
}

$mysqlExe = 'D:\mysql\MySQL Server 8.0\bin\mysql.exe'
if (-not (Test-Path $mysqlExe)) {
    $cmd = Get-Command mysql -ErrorAction SilentlyContinue
    if ($cmd) { $mysqlExe = $cmd.Source }
}
if ((Test-Path $mysqlExe) -and (Test-Tcp $dbHost $dbPort 1500) -and $envMap.ContainsKey('DB_USERNAME')) {
    # version='0' 是 Flyway 的 baseline 占位记录，不算一次迁移，统计时要排除
    $q = "SELECT CONCAT((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='$dbName'),'|',IFNULL((SELECT CONCAT(COUNT(*),'/',(SELECT version FROM $dbName.flyway_schema_history WHERE version IS NOT NULL ORDER BY installed_rank DESC LIMIT 1)) FROM $dbName.flyway_schema_history WHERE version IS NOT NULL AND version <> '0' AND success=1),'none'));"
    $res = & $mysqlExe -h $dbHost -P $dbPort -u $envMap['DB_USERNAME'] "-p$($envMap['DB_PASSWORD'])" -N -e $q 2>&1 | Where-Object { $_ -notmatch 'Using a password' }
    $line = ($res | Select-Object -First 1)
    if ($line -match '^(\d+)\|(.+)$') {
        $tables = [int]$Matches[1]; $fly = $Matches[2]
        if ($tables -eq 0) {
            Add-Result '数据库' 'WARN' "库 $dbName 是空库（0 张表）" '直接 start 即可，Flyway 会建到 V11；账号 admin/123456'
        } elseif ($fly -eq 'none') {
            Add-Result '数据库' 'WARN' "库 $dbName 有 $tables 张表但没有 Flyway 历史" '老的半迁移库，先跑 Flyway baseline 或按 docs/39 §7.3 处理'
        } else {
            Add-Result '数据库' 'OK' "库 $dbName：$tables 张表，Flyway $fly" ''
        }
    } else {
        Add-Result '数据库' 'FAIL' "连库失败：$line" '核对 DB_USERNAME/DB_PASSWORD，以及账号对该库的权限'
    }
} else {
    Add-Result '数据库' 'WARN' '找不到 mysql 客户端，跳过深检' '手动确认库和账号；或用 Navicat 连一下'
}

# ---------- 4. 端口与实例 ----------
$port8888 = Get-NetTCPConnection -State Listen -LocalPort 8888 -ErrorAction SilentlyContinue
if ($port8888) {
    $healthy = $false
    try { $r = Invoke-WebRequest 'http://127.0.0.1:8888/hrent/actuator/health' -TimeoutSec 5 -UseBasicParsing; $healthy = ($r.StatusCode -eq 200) } catch { }
    if ($healthy) { Add-Result '后端 8888' 'OK' '正在运行且健康检查通过' '' }
    else { Add-Result '后端 8888' 'WARN' '端口被占用但不是健康的本服务' 'start.cmd stop 清理，或 --port 换端口' }
} else {
    Add-Result '后端 8888' 'WARN' '未运行' 'start.cmd 启动'
}

if (Get-NetTCPConnection -State Listen -LocalPort 8080 -ErrorAction SilentlyContinue) {
    Add-Result '前端 8080' 'OK' 'dev server 正在运行' ''
} else {
    Add-Result '前端 8080' 'WARN' '未运行（单进程模式不需要）' '要热更新时用 start.cmd dev'
}

# ---------- 5. 输出 ----------
$fail = @($results | Where-Object { $_.State -eq 'FAIL' })
if ($Json) {
    [pscustomobject]@{ ok = ($fail.Count -eq 0); items = $results } | ConvertTo-Json -Depth 4
} else {
    Write-Host ''
    Write-Host '房屋租赁系统 · 环境自检' -ForegroundColor Cyan
    Write-Host ('-' * 72)
    foreach ($r in $results) {
        $color = switch ($r.State) { 'OK' { 'Green' } 'WARN' { 'Yellow' } default { 'Red' } }
        Write-Host ('[{0,-4}] {1,-10} {2}' -f $r.State, $r.Name, $r.Detail) -ForegroundColor $color
        if ($r.Fix -and $r.State -ne 'OK') { Write-Host ('          -> ' + $r.Fix) -ForegroundColor DarkGray }
    }
    Write-Host ('-' * 72)
    if ($fail.Count -eq 0) {
        Write-Host '结论：没有阻断项。WARN 不影响启动，按需处理。' -ForegroundColor Green
        Write-Host '下一步：start.cmd，然后打开 http://localhost:8888/hrent/web/index.html'
    } else {
        Write-Host ('结论：有 ' + $fail.Count + ' 项阻断，先按上面的 -> 提示修，再 start.cmd。') -ForegroundColor Red
    }
}

if ($fail.Count -gt 0) { exit 1 } else { exit 0 }
