# =============================================================================
# v2 P1 验收冒烟（计费规则 + 合同签约前状态机）
# 前置：后端在测试端口启动（默认 8901，管理端口 9101），可写开发库
# 用法：pwsh -File scripts/v2_p1_smoke.ps1 [-Base http://127.0.0.1:8901/hrent]
# 说明：会真实写库，但结束时会停用测试规则、终止测试租约、取消续租草稿。
# =============================================================================
param(
  [string]$Base = 'http://127.0.0.1:8901/hrent'
)

$fail = 0
function Check($name, $actual, $expected) {
  $ok = ($actual -eq $expected)
  if (-not $ok) { $script:fail++ }
  Write-Output ("[{0}] {1} -> {2}（期望 {3}）" -f $(if ($ok) { 'PASS' } else { 'FAIL' }), $name, $actual, $expected)
}

function Headers($token) {
  $h = @{}; if ($token) { $h['token'] = $token }; return $h
}
function PostForm($url, $body) {
  Invoke-RestMethod -Method Post -Uri $url -Body $body -ContentType 'application/x-www-form-urlencoded'
}
function PostJson($url, $obj, $token) {
  $p = @{ Method = 'Post'; Uri = $url; ContentType = 'application/json;charset=UTF-8'; Headers = (Headers $token) }
  if ($null -ne $obj) { $p['Body'] = ($obj | ConvertTo-Json -Depth 6) }
  Invoke-RestMethod @p
}
function PostEmpty($url, $token) {
  Invoke-RestMethod -Method Post -Uri $url -Headers (Headers $token)
}
function GetApi($url, $token) {
  Invoke-RestMethod -Method Get -Uri $url -Headers (Headers $token)
}

Write-Output '== 1. 登录 =='
$lisi = PostForm "$Base/user/login" @{ loginName = 'lisi'; password = '123456' }
$zhang = PostForm "$Base/user/login" @{ loginName = 'zhangsan'; password = '123456' }
# 正式库的租客登录名是 liuyang/chenjing 等，测试库种子是 SEEDT1；按顺序探测，避免脚本绑死单一数据集
$tenant = $null
$tenantLogin = $null
foreach ($u in @('SEEDT1', 'liuyang', 'chenjing')) {
  try {
    $candidate = PostForm "$Base/user/login" @{ loginName = $u; password = '123456' }
    if ($candidate.code -eq '200') { $tenant = $candidate; $tenantLogin = $u; break }
  } catch { }
}
Check 'lisi 登录' $lisi.code '200'
Check 'zhangsan 登录' $zhang.code '200'
Check '租客登录' $(if ($tenant) { $tenant.code } else { 'NONE' }) '200'
if (-not $tenant) { Write-Output 'FAILED: 找不到可登录的租客账号（尝试 SEEDT1/liuyang/chenjing）'; exit 1 }
$lisiId = (GetApi "$Base/user/getLoginData" $lisi.data).data.id
$tenantId = (GetApi "$Base/user/getLoginData" $tenant.data).data.id

Write-Output '== 2. 计费规则：默认/房东级/房源级/停用回退 =='
$current = GetApi "$Base/api/v2/billing-rule/current" $lisi.data
Check '默认规则存在' $current.code '200'
Check '默认 payDay=5' $current.data.payDay 5
Check '默认来源 GLOBAL' $current.data.source 'GLOBAL'

$saved = PostJson "$Base/api/v2/billing-rule/save" @{
  payDay = 8; rentAmountFen = 250000; depositAmountFen = 250000; remark = 'v2-smoke-landlord'
} $lisi.data
Check '保存房东级规则' $saved.code '200'
Check '房东级 payDay=8' $saved.data.payDay 8
$ruleId = $saved.data.id
$current = GetApi "$Base/api/v2/billing-rule/current" $lisi.data
Check '房东级生效' $current.data.source 'LANDLORD'
Check '房东级固定租金' $current.data.rentAmountFen 250000

$houses = PostJson "$Base/houseResource/findPage" @{ pageNo = 1; pageSize = 50 } $lisi.data
$houseId = $null
if ($houses.data.list) { $houseId = $houses.data.list[0].id }
Check '找到 lisi 房源' ([bool]$houseId) $true

$houseRule = PostJson "$Base/api/v2/billing-rule/save" @{
  houseId = $houseId; payDay = 10; rentAmountFen = 260000; remark = 'v2-smoke-house'
} $lisi.data
Check '保存房源级规则' $houseRule.code '200'
Check '房源级来源 HOUSE' $houseRule.data.scopeType 'HOUSE'
$houseRuleId = $houseRule.data.id
$current = GetApi "$Base/api/v2/billing-rule/current?houseId=$houseId" $lisi.data
Check '房源级覆盖房东级' $current.data.source 'HOUSE'
Check '房源级 payDay=10' $current.data.payDay 10

$r = PostJson "$Base/api/v2/billing-rule/$houseRuleId/disable" $null $lisi.data
Check '停用房源级规则' $r.code '200'
$current = GetApi "$Base/api/v2/billing-rule/current?houseId=$houseId" $lisi.data
Check '回退房东级' $current.data.source 'LANDLORD'

$r = PostJson "$Base/api/v2/billing-rule/$ruleId/disable" $null $lisi.data
Check '停用房东级规则' $r.code '200'
$current = GetApi "$Base/api/v2/billing-rule/current" $lisi.data
Check '回退平台默认' $current.data.source 'GLOBAL'

$r = GetApi "$Base/api/v2/billing-rule/current" $tenant.data
Check '租客读规则 403' $r.code '403'

Write-Output '== 3. 合同：草稿→待租客→待房东→待签署→已签署 =='
# 选一个没有生效租约的 lisi 房源，保证脚本可重复执行
$rentings = PostJson "$Base/houseRenting/findPage" @{ pageNo = 1; pageSize = 100 } $lisi.data
$activeHouse = @{}
if ($rentings.data.list) {
  foreach ($x in $rentings.data.list) { if ($x.status -eq 0 -or $x.status -eq '0') { $activeHouse[$x.houseId] = $true } }
}
$houseId = $null
if ($houses.data.list) {
  foreach ($h in $houses.data.list) { if (-not $activeHouse.ContainsKey($h.id)) { $houseId = $h.id; break } }
}
Check '找到可签约房源' ([bool]$houseId) $true

$today = (Get-Date).ToString('yyyy-MM-dd')
$end = (Get-Date).AddDays(365).ToString('yyyy-MM-dd')
$createBody = @{
  houseId = $houseId; tenantId = $tenantId; startDate = $today; endDate = $end;
  rentFen = 200000; depositFen = 200000; payDay = 5; remark = 'v2-smoke-contract'
}
$c = PostJson "$Base/api/v2/contract" $createBody $lisi.data
Check '创建合同草稿' $c.code '200'
Check '初始状态 DRAFT' $c.data.status 'DRAFT'
$contractId = $c.data.id

$r = PostJson "$Base/api/v2/contract" $createBody $zhang.data
Check '其他房东代签 403' $r.code '403'
$r = PostJson "$Base/api/v2/contract" $createBody $tenant.data
Check '租客创建合同 403' $r.code '403'

$r = PostEmpty "$Base/api/v2/contract/$contractId/submit" $lisi.data
Check '提交租客确认' $r.data.status 'PENDING_TENANT'
$r = PostEmpty "$Base/api/v2/contract/$contractId/tenant-confirm" $tenant.data
Check '租客确认' $r.data.status 'PENDING_LANDLORD'
$r = PostEmpty "$Base/api/v2/contract/$contractId/landlord-confirm" $lisi.data
Check '房东确认' $r.data.status 'PENDING_SIGN'
$r = PostJson "$Base/api/v2/contract/$contractId/sign" $null $lisi.data
Check '模拟签署' $r.data.status 'SIGNED'
$leaseId = $r.data.leaseId
Check '签署生成租约' ([bool]$leaseId) $true

$r = PostJson "$Base/api/v2/contract/$contractId/renew" $null $lisi.data
Check '续租新建草稿' $r.data.status 'DRAFT'
Check '续租来源正确' $r.data.renewalOf $contractId
$renewId = $r.data.id
$r = PostJson "$Base/api/v2/contract/$renewId/cancel" @{ reason = 'v2 smoke cleanup' } $lisi.data
Check '取消续租草稿' $r.data.status 'CANCELLED'

# 清理：终止本次生成的租约，避免房源被长期占用、脚本可重复执行
$r = PostJson "$Base/api/v2/lease/$leaseId/terminate" @{ actualEndDate = $today; reason = 'v2 smoke cleanup' } $lisi.data
Check '清理测试租约' $r.code '200'

Write-Output ''
if ($fail -eq 0) { Write-Output 'ALL PASS' } else { Write-Output ("FAILED: {0}" -f $fail); exit 1 }
