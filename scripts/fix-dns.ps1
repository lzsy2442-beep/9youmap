# 修复本机 DNS：把网卡 DNS 改成公共解析，并清理缓存
#
# 用法（二选一）：
#   1. 右键这个文件 →「使用 PowerShell 运行」（会自动请求管理员权限）
#   2. 以管理员身份打开 PowerShell，执行：
#        powershell -ExecutionPolicy Bypass -File "E:\9友地图\scripts\fix-dns.ps1"
#
# 还原成原来的 DNS：
#        powershell -ExecutionPolicy Bypass -File "E:\9友地图\scripts\fix-dns.ps1" -Restore
#
# 只看现状不改动：
#        powershell -ExecutionPolicy Bypass -File "E:\9友地图\scripts\fix-dns.ps1" -Diag

param(
  [switch]$Restore,
  [switch]$Diag
)

$ErrorActionPreference = 'Continue'
$backupFile = Join-Path $PSScriptRoot 'dns-backup.json'

function Step($t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function Ok($t)   { Write-Host "  [OK] $t" -ForegroundColor Green }
function Warn($t) { Write-Host "  [!]  $t" -ForegroundColor Yellow }

# 公共 DNS
$dns4 = @('223.5.5.5', '119.29.29.29')
$dns6 = @('2400:3200::1', '2402:4e00::')

# ── 管理员检查 ────────────────────────────────────────────
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin -and -not $Diag) {
  Warn '需要管理员权限，正在重新启动…'
  $argLine = '-NoProfile -ExecutionPolicy Bypass -File "' + $PSCommandPath + '"'
  if ($Restore) { $argLine = $argLine + ' -Restore' }
  try {
    Start-Process powershell -Verb RunAs -ArgumentList $argLine | Out-Null
    exit 0
  } catch {
    Warn '提权被取消。请右键脚本 →「使用 PowerShell 运行」。'
    exit 1
  }
}

# ── 找出正在使用的网卡 ────────────────────────────────────
Step '当前网络'
$adapters = @(Get-NetIPConfiguration | Where-Object {
  $_.NetAdapter.Status -eq 'Up' -and ($_.IPv4DefaultGateway -or $_.IPv6DefaultGateway)
})
if ($adapters.Count -eq 0) {
  Warn '没找到已连接且有默认网关的网卡，请确认电脑已联网。'
  exit 1
}

foreach ($a in $adapters) {
  $idx = $a.InterfaceIndex
  $v4list = @((Get-DnsClientServerAddress -InterfaceIndex $idx -AddressFamily IPv4).ServerAddresses)
  $v6list = @((Get-DnsClientServerAddress -InterfaceIndex $idx -AddressFamily IPv6).ServerAddresses)
  $v4txt = if ($v4list.Count -gt 0) { $v4list -join ', ' } else { '(自动)' }
  $v6txt = if ($v6list.Count -gt 0) { $v6list -join ', ' } else { '(自动)' }
  Write-Host ("  网卡[{0}] {1}" -f $idx, $a.InterfaceAlias)
  Write-Host ("    IPv4 DNS: {0}" -f $v4txt)
  Write-Host ("    IPv6 DNS: {0}" -f $v6txt)
}

# ── 只诊断 ────────────────────────────────────────────────
if ($Diag) {
  Step '解析测试'
  foreach ($name in @('jiyoumap.top', 'api.cloudflare.com')) {
    try {
      $r = @(Resolve-DnsName $name -Type A -DnsOnly -ErrorAction Stop | Where-Object { $_.IPAddress })
      if ($r.Count -gt 0) {
        Ok ("{0} -> {1}" -f $name, (($r | Select-Object -First 3).IPAddress -join ', '))
      } else {
        Warn ("{0} 没有返回 A 记录" -f $name)
      }
    } catch {
      Warn ("{0} 解析失败: {1}" -f $name, $_.Exception.Message)
    }
  }
  exit 0
}

# ── 还原 ──────────────────────────────────────────────────
if ($Restore) {
  Step '还原 DNS'
  if (Test-Path $backupFile) {
    $saved = Get-Content $backupFile -Raw | ConvertFrom-Json
    foreach ($item in $saved) {
      try {
        $addrs = @($item.IPv4) | Where-Object { $_ }
        if ($addrs.Count -gt 0) {
          Set-DnsClientServerAddress -InterfaceIndex $item.Index -ServerAddresses $addrs -ErrorAction Stop
        } else {
          Set-DnsClientServerAddress -InterfaceIndex $item.Index -ResetServerAddresses -ErrorAction Stop
        }
        Ok ("{0} 已还原" -f $item.Alias)
      } catch {
        Warn ("{0} 还原失败: {1}" -f $item.Alias, $_.Exception.Message)
      }
    }
  } else {
    Warn ("找不到备份 {0}，改为恢复为「自动获取」" -f $backupFile)
    foreach ($a in $adapters) {
      try {
        Set-DnsClientServerAddress -InterfaceIndex $a.InterfaceIndex -ResetServerAddresses -ErrorAction Stop
        Ok ("{0} 已恢复为自动" -f $a.InterfaceAlias)
      } catch {
        Warn ("恢复失败: {0}" -f $_.Exception.Message)
      }
    }
  }
  ipconfig /flushdns | Out-Null
  Ok 'DNS 缓存已清理'
  Read-Host '按回车退出'
  exit 0
}

# ── 备份 ──────────────────────────────────────────────────
Step '备份当前设置'
$saved = @()
foreach ($a in $adapters) {
  $idx = $a.InterfaceIndex
  $v4 = @((Get-DnsClientServerAddress -InterfaceIndex $idx -AddressFamily IPv4).ServerAddresses)
  $v6 = @((Get-DnsClientServerAddress -InterfaceIndex $idx -AddressFamily IPv6).ServerAddresses)
  $saved += [pscustomobject]@{ Index = $idx; Alias = $a.InterfaceAlias; IPv4 = $v4; IPv6 = $v6 }
}
$saved | ConvertTo-Json -Depth 4 | Set-Content -Path $backupFile -Encoding UTF8
Ok ("已保存到 {0}（用 -Restore 可还原）" -f $backupFile)

# ── 应用 ──────────────────────────────────────────────────
Step '设置为公共 DNS'
foreach ($a in $adapters) {
  $idx = $a.InterfaceIndex
  try {
    Set-DnsClientServerAddress -InterfaceIndex $idx -ServerAddresses $dns4 -ErrorAction Stop
    Ok ("{0} IPv4 DNS -> {1}" -f $a.InterfaceAlias, ($dns4 -join ', '))
  } catch {
    Warn ("{0} IPv4 设置失败: {1}" -f $a.InterfaceAlias, $_.Exception.Message)
  }

  $v6addr = @($a.IPv6Address | Where-Object { $_ })
  if ($v6addr.Count -gt 0) {
    try {
      Set-DnsClientServerAddress -InterfaceIndex $idx -AddressFamily IPv6 -ServerAddresses $dns6 -ErrorAction SilentlyContinue
      Ok ("{0} IPv6 DNS -> {1}" -f $a.InterfaceAlias, ($dns6 -join ', '))
    } catch {
      Warn ("{0} IPv6 设置失败（可忽略）" -f $a.InterfaceAlias)
    }
  }
}

Step '清理缓存'
ipconfig /flushdns | Out-Null
ipconfig /registerdns | Out-Null
Ok '完成'

# ── 验证 ──────────────────────────────────────────────────
Step '验证'
Start-Sleep -Seconds 2
$resolved = $false
foreach ($srv in $dns4) {
  try {
    $r = @(Resolve-DnsName 'jiyoumap.top' -Type A -Server $srv -DnsOnly -ErrorAction Stop | Where-Object { $_.IPAddress })
    if ($r.Count -gt 0) {
      Ok ("{0} 解析 jiyoumap.top -> {1}" -f $srv, (($r | Select-Object -First 3).IPAddress -join ', '))
      $resolved = $true
    }
  } catch {
    Warn ("{0} 解析失败" -f $srv)
  }
}

if ($resolved) {
  try {
    $resp = Invoke-WebRequest -Uri 'https://jiyoumap.top/api/health' -UseBasicParsing -TimeoutSec 12
    Ok ("https://jiyoumap.top/api/health -> HTTP {0}" -f $resp.StatusCode)
    Write-Host ("  内容: {0}" -f $resp.Content) -ForegroundColor DarkGray
  } catch {
    Warn ("网站请求失败: {0}" -f $_.Exception.Message)
    Write-Host '  若解析成功但请求失败，重启电脑后再试。' -ForegroundColor DarkGray
  }
} else {
  Warn '解析仍失败。建议重启电脑；仍不行就在网卡属性里取消勾选「Internet 协议版本 6 (TCP/IPv6)」。'
}

Write-Host "`n随时可用 -Restore 参数还原。" -ForegroundColor DarkGray
Read-Host '按回车退出'
