# =============================================================================
# 演示前自检（只读，不改配置）
#
#   pwsh -File scripts/demo-check.ps1
#   pwsh -File scripts/demo-check.ps1 -BaseUrl http://127.0.0.1:18086
#
# 检查：JDK、.env 关键变量、MySQL 端口、后端健康、管理员登录、Mock 开关；
# 最后打印演示清单。退出码 0=无 FAIL，1=有 FAIL。
# =============================================================================
param(
    [string]$BaseUrl = 'http://127.0.0.1:8888',
    [string]$ManagementUrl = 'http://127.0.0.1:9090',
    [string]$LoginName = 'admin',
    [string]$Password = '123456'
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$results = New-Object System.Collections.ArrayList
function Add-Result($name, $state, $detail, $fix) {
    [void]$results.Add([pscustomobject]@{ Name = $name; State = $state; Detail = $detail; Fix = $fix })
}

function Test-Tcp($hostName, $port, $timeoutMs = 1500) {
    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $iar = $client.BeginConnect($hostName, [int]$port, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne($timeoutMs)) { $client.Close(); return $false }
        $client.EndConnect($iar) | Out-Null
        $client.Close()
        return $true
    } catch { return $false }
}

# 1. JDK
$javaOk = $false
if (Get-Command java -ErrorAction SilentlyContinue) {
    $version = (& java -version 2>&1 | Out-String)
    if ($version -match 'version "(\d+)') {
        $major = [int]$Matches[1]
        if ($major -eq 1 -and $version -match 'version "1\.(\d+)') { $major = [int]$Matches[1] }
        $javaOk = $major -ge 17
        Add-Result 'JDK' $(if ($javaOk) { 'OK' } else { 'FAIL' }) "major=$major（要求 ≥17）" '安装 JDK 17，设置 JAVA_HOME'
    } else {
        Add-Result 'JDK' 'WARN' 'java 存在但版本识别失败' '手动 java -version 确认 ≥17'
    }
} else {
    Add-Result 'JDK' 'FAIL' 'PATH 中没有 java' '安装 JDK 17 并加入 PATH'
}

# 2. .env
$envPath = Join-Path $root '.env'
if (-not (Test-Path $envPath)) {
    Add-Result '.env' 'FAIL' '根目录没有 .env' 'copy .env.example .env 后填写 DB/TOKEN'
} else {
    Add-Result '.env' 'OK' '存在' ''
    $envText = Get-Content $envPath -Raw
    foreach ($key in @('DB_URL', 'DB_PASSWORD', 'TOKEN_SECRET', 'TOKEN_REQUIRE_SECRET', 'MEDIA_CHECK_MOCK_ENABLED')) {
        if ($envText -match "(?m)^$key=(.*)$") {
            $value = $Matches[1].Trim()
            if ($key -eq 'DB_PASSWORD' -and $value -match 'change-me') {
                Add-Result $key 'FAIL' '仍是占位符' '填写本机 MySQL 密码'
            } elseif ($key -eq 'TOKEN_SECRET' -and ($value -match 'change-me' -or $value.Length -lt 32)) {
                Add-Result $key 'FAIL' '仍是占位符或长度 <32' 'openssl rand -base64 32 生成'
            } else {
                Add-Result $key 'OK' $(if ($key -match 'PASSWORD|SECRET') { '已填写（值不显示）' } else { $value }) ''
            }
        } else {
            Add-Result $key 'WARN' '未显式配置，将走默认值' '在 .env 中补上'
        }
    }
}

# 3. MySQL / 后端端口
Add-Result 'MySQL 3306' $(if (Test-Tcp '127.0.0.1' 3306) { 'OK' } else { 'FAIL' }) 'TCP 连接' '启动 MySQL 或改 DB_URL'
$baseUri = [Uri]$BaseUrl
Add-Result "后端 $($baseUri.Port)" $(if (Test-Tcp $baseUri.Host $baseUri.Port) { 'OK' } else { 'FAIL' }) 'TCP 连接' '启动后端 java -jar ...'

# 4. 健康检查
try {
    $health = Invoke-RestMethod -Uri "$ManagementUrl/actuator/health" -TimeoutSec 5
    Add-Result '健康检查' $(if ($health.status -eq 'UP') { 'OK' } else { 'WARN' }) "status=$($health.status)" '查看后端日志'
} catch {
    try {
        $health = Invoke-RestMethod -Uri "$BaseUrl/actuator/health" -TimeoutSec 5
        Add-Result '健康检查' $(if ($health.status -eq 'UP') { 'OK' } else { 'WARN' }) "status=$($health.status)" '查看后端日志'
    } catch {
        Add-Result '健康检查' 'WARN' "管理端口不可达：$($_.Exception.Message)" '确认 MANAGEMENT_PORT 或后端已启动'
    }
}

# 5. 登录
$token = $null
try {
    $login = Invoke-RestMethod -Method Post -Uri "$BaseUrl/hrent/user/login" `
        -Body @{ loginName = $LoginName; password = $Password } `
        -ContentType 'application/x-www-form-urlencoded' -TimeoutSec 8
    if ($login.code -eq '200' -and $login.data) {
        $token = $login.data
        Add-Result '管理员登录' 'OK' "token 长度=$($token.Length)" ''
    } else {
        Add-Result '管理员登录' 'FAIL' "code=$($login.code) message=$($login.message)" '确认账号/口令与种子数据'
    }
} catch {
    Add-Result '管理员登录' 'FAIL' $_.Exception.Message '后端未启动或端口不对'
}

# 6. 演示清单
$mockEnabled = $false
if (Test-Path $envPath) {
    $mockEnabled = (Get-Content $envPath -Raw) -match '(?m)^MEDIA_CHECK_MOCK_ENABLED=true'
}

Write-Host ''
Write-Host '================ 演示自检结果 ================' -ForegroundColor Cyan
$results | Format-Table -AutoSize Name, State, Detail, Fix | Out-String | Write-Host
$fail = @($results | Where-Object { $_.State -eq 'FAIL' }).Count
Write-Host "FAIL=$fail  WARN=$(@($results | Where-Object { $_.State -eq 'WARN' }).Count)" -ForegroundColor $(if ($fail -gt 0) { 'Red' } else { 'Green' })

Write-Host ''
Write-Host '演示清单：' -ForegroundColor Cyan
Write-Host '  [ ] 管理员 admin/123456 登录后台'
Write-Host '  [ ] 租客 liuyang/123456 登录，查看我的账单/租约'
Write-Host '  [ ] 新建或选择 UNPAID 账单，Mock 支付后状态变 PAID'
Write-Host '  [ ] 上传一张图片，pic_audit 记录 PENDING（无真实微信凭证时正常）'
Write-Host "  [ ] mediaCheck MOCK 开关：$(if ($mockEnabled) { '已开启' } else { '未开启（需 MEDIA_CHECK_MOCK_ENABLED=true）' })"
Write-Host '  [ ] 发送 87014 MOCK 回调，图片从房源详情/列表消失'
Write-Host '  [ ] 重复同一 event_id，返回 DUPLICATE 且状态不变'
Write-Host '  [ ] 生产演示前关闭 PAYMENT_MOCK_ENABLED / MEDIA_CHECK_MOCK_ENABLED'
Write-Host ''
Write-Host '详细步骤：docs/demo-runbook.md；回调签名：docs/media-check-integration.md' -ForegroundColor DarkGray

if ($fail -gt 0) { exit 1 } else { exit 0 }
