# =============================================================================
# P0 验收冒烟脚本（docs/46 P0-1/P0-2/P0-3/P0-6）
# 前置：后端以测试端口启动（默认 8901，管理端口 9101），数据库为可写开发库
# 用法：pwsh -File scripts/p0_smoke.ps1 [-Base http://127.0.0.1:8901/hrent] [-Mgmt http://127.0.0.1:9101]
# 说明：除「跨房东 403」外不做任何真实写库；该用例在 service 之前返回，不会改数据。
# =============================================================================
param(
  [string]$Base = 'http://127.0.0.1:8901/hrent',
  [string]$Mgmt = 'http://127.0.0.1:9101'
)

$fail = 0
function Check($name, $actual, $expected) {
  $ok = ($actual -eq $expected)
  if (-not $ok) { $script:fail++ }
  Write-Output ("[{0}] {1} -> {2}（期望 {3}）" -f $(if ($ok) { 'PASS' } else { 'FAIL' }), $name, $actual, $expected)
}

function PostForm($url, $body, $token) {
  $headers = @{}; if ($token) { $headers['token'] = $token }
  Invoke-RestMethod -Method Post -Uri $url -Body $body -ContentType 'application/x-www-form-urlencoded' -Headers $headers
}
function PostJson($url, $obj, $token) {
  $headers = @{}; if ($token) { $headers['token'] = $token }
  Invoke-RestMethod -Method Post -Uri $url -Body ($obj | ConvertTo-Json -Depth 5) -ContentType 'application/json;charset=UTF-8' -Headers $headers
}
function PostRaw($url, $body, $token) {
  $headers = @{}; if ($token) { $headers['token'] = $token }
  Invoke-WebRequest -Method Post -Uri $url -Body $body -ContentType 'application/json' -Headers $headers -SkipHttpErrorCheck
}

Write-Output '== 1. 登录（公开端点） =='
$admin = PostForm "$Base/user/login" @{ loginName = 'admin'; password = '123456' }
$zhang = PostForm "$Base/user/login" @{ loginName = 'zhangsan'; password = '123456' }
$lisi  = PostForm "$Base/user/login" @{ loginName = 'lisi'; password = '123456' }
Check 'admin 登录' $admin.code '200'
Check 'zhangsan 登录' $zhang.code '200'
Check 'lisi 登录' $lisi.code '200'

Write-Output '== 2. 存量写接口无 token 必须 600 =='
$r = PostRaw "$Base/houseResource/save" '{"title":"probe"}' $null
Check 'houseResource/save 无 token' ($r.Content | ConvertFrom-Json).code '600'
$r = PostRaw "$Base/collection/delete" '{"id":"x"}' $null
Check 'collection/delete 无 token' ($r.Content | ConvertFrom-Json).code '600'

Write-Output '== 3. 存量读接口无 token 必须 600 =='
$r = PostRaw "$Base/user/findPage" '{"pageNo":1,"pageSize":3}' $null
Check 'user/findPage 无 token' ($r.Content | ConvertFrom-Json).code '600'
$r = PostRaw "$Base/houseResource/findPage" '{"pageNo":1,"pageSize":3}' $null
Check 'houseResource/findPage 无 token' ($r.Content | ConvertFrom-Json).code '600'

Write-Output '== 4. 公开端点无 token 仍可用 =='
$r = PostRaw "$Base/sysCommon/getBaseInfo" '' $null
Check 'sysCommon/getBaseInfo' ($r.Content | ConvertFrom-Json).code '200'
$r = PostRaw "$Base/wechat/getHouseById" '{"id":"SEEDH0001"}' $null
Check 'wechat/getHouseById' ($r.Content | ConvertFrom-Json).code '200'
$u = PostJson "$Base/wechat/getUserById" @{ id = 'SEEDL1' } $null
Check 'wechat/getUserById 手机号脱敏' $u.data.mobile '138****8001'

Write-Output '== 5. password 不回传 / 手机号按身份返回 =='
$u = PostForm "$Base/user/get" @{ id = '1' } $admin.data
Check 'admin 查自己：无 password 字段' (($u.data.PSObject.Properties.Name -join ',') -match 'password') $false
$u = PostForm "$Base/user/get" @{ id = '1' } $zhang.data
Check 'zhangsan 查 admin：手机号脱敏' $u.data.mobile '138****0000'
$p = PostForm "$Base/user/findPage" @{ pageNo = 1; pageSize = 5 } $admin.data
Check 'user/findPage 列表脱敏' ($p.data.list[0].mobile -match '^\d{3}\*{4}\d{4}$') $true

Write-Output '== 6. CORS 白名单 =='
$r = Invoke-WebRequest -Method Options -Uri "$Base/user/login" -Headers @{ Origin = 'https://evil.com'; 'Access-Control-Request-Method' = 'POST' } -SkipHttpErrorCheck
Check 'evil.com 无 ACAO' ([string]::IsNullOrEmpty($r.Headers['Access-Control-Allow-Origin'])) $true
$r = Invoke-WebRequest -Method Options -Uri "$Base/user/login" -Headers @{ Origin = 'http://localhost:8080'; 'Access-Control-Request-Method' = 'POST' } -SkipHttpErrorCheck
Check 'localhost:8080 有 ACAO' ($r.Headers['Access-Control-Allow-Origin'] -join ',') 'http://localhost:8080'
Check 'localhost:8080 credentials' ($r.Headers['Access-Control-Allow-Credentials'] -join ',') 'true'

Write-Output '== 7. Actuator / Swagger =='
$r = Invoke-WebRequest -Method Get -Uri "$Base/actuator/prometheus" -SkipHttpErrorCheck
Check '主端口 actuator/prometheus 不可用' $r.StatusCode 404
$r = Invoke-WebRequest -Method Get -Uri "$Mgmt/actuator/prometheus" -SkipHttpErrorCheck
Check '管理端口 actuator/prometheus 可用' $r.StatusCode 200
$r = Invoke-WebRequest -Method Get -Uri "$Base/v3/api-docs" -SkipHttpErrorCheck
Check 'Swagger api-docs 404' $r.StatusCode 404
$r = Invoke-WebRequest -Method Get -Uri "$Base/swagger-ui.html" -SkipHttpErrorCheck
Check 'Swagger UI 404' $r.StatusCode 404

Write-Output '== 8. 越权 403（不落库） =='
$lisiHouses = PostJson "$Base/houseResource/findPage" @{ pageNo = 1; pageSize = 3 } $lisi.data
$lisiHouseId = $null
if ($lisiHouses.data.list) { $lisiHouseId = $lisiHouses.data.list[0].id }
$r = PostRaw "$Base/houseResource/save" (@{ id = $lisiHouseId } | ConvertTo-Json) $zhang.data
Check 'zhangsan 改 lisi 房源' ($r.Content | ConvertFrom-Json).code '403'

Write-Output '== 9. 带 token 的写接口不被误拦 =='
$r = PostRaw "$Base/houseResource/save" '{"id":"__p0_probe__"}' $zhang.data
Check '带 token 通过鉴权（非 600）' (($r.Content | ConvertFrom-Json).code -ne '600') $true

Write-Output ''
if ($fail -eq 0) { Write-Output 'ALL PASS' } else { Write-Output ("FAILED: {0}" -f $fail); exit 1 }
