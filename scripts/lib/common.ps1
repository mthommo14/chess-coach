# Shared by start.ps1 and stop.ps1. Windows PowerShell 5.1; keep this file ASCII only.

Set-StrictMode -Version Latest

$script:Root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$script:Logs = Join-Path $Root 'logs'
$script:LocalDir = Join-Path $Root '.local'
$script:TokenFile = Join-Path $LocalDir 'chess-coach-token'
$script:StateFile = Join-Path $Logs 'state.json'
$script:QrFile = Join-Path $Logs 'expo-go-qr.png'

$script:Services = @{
    backend = @{ Name = 'backend'; Port = 8000; Title = 'backend' }
    expo    = @{ Name = 'expo'; Port = 8081; Title = 'Expo dev server' }
}

function Get-PidFile([string]$Name) { Join-Path $Logs "$Name.pid" }
function Get-LogFile([string]$Name) { Join-Path $Logs "$Name.log" }

function Write-Utf8File([string]$Path, [string]$Text) {
    [IO.File]::WriteAllText($Path, $Text, (New-Object Text.UTF8Encoding($false)))
}

function Read-ServicePid([string]$Name) {
    $file = Get-PidFile $Name
    if (-not (Test-Path $file)) { return $null }
    $text = (Get-Content -Raw $file).Trim()
    $value = 0
    if ([int]::TryParse($text, [ref]$value)) { return $value }
    return $null
}

function Get-ProcessInfo([int]$ProcessId) {
    Get-CimInstance Win32_Process -Filter "ProcessId = $ProcessId" -ErrorAction SilentlyContinue
}

function Test-ProcessAlive([object]$ProcessId) {
    if ($null -eq $ProcessId) { return $false }
    return $null -ne (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue)
}

function Get-PortOwners([int]$Port) {
    $owners = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique)
    return @($owners | Where-Object { $_ -gt 0 })
}

# True when the process was started from this repository (its command line names a path inside it).
function Test-OwnProcess([object]$Info) {
    if ($null -eq $Info -or $null -eq $Info.CommandLine) { return $false }
    return $Info.CommandLine.IndexOf($Root, [StringComparison]::OrdinalIgnoreCase) -ge 0
}

function Stop-ProcessTree([int]$ProcessId) {
    if (-not (Test-ProcessAlive $ProcessId)) { return }
    # taskkill /T ends the process and every process it started, which Stop-Process cannot do in 5.1.
    & taskkill.exe /PID $ProcessId /T /F 2>&1 | Out-Null
}

function Test-BackendHealthy {
    try {
        $health = Invoke-RestMethod -Uri 'http://127.0.0.1:8000/api/health' -TimeoutSec 3
        return [bool]$health.ok
    } catch {
        return $false
    }
}

function Get-BackendHealth {
    try { return Invoke-RestMethod -Uri 'http://127.0.0.1:8000/api/health?counts=true' -TimeoutSec 5 } catch { return $null }
}

# True when the running backend was given an access token, as it is for the phone. The address is one that is
# about no player, because one about a player answers that nobody is set up before it asks for the token.
function Test-BackendAsksForToken {
    try {
        Invoke-WebRequest -Uri 'http://127.0.0.1:8000/api/steps' -UseBasicParsing -TimeoutSec 10 | Out-Null
        return $false
    } catch [Net.WebException] {
        return $null -ne $_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401
    }
}

# Windows PowerShell 5.1 returns a body without a text content type (Expo's /status) as bytes.
function Get-ResponseText([object]$Response) {
    if ($Response.Content -is [byte[]]) { return [Text.Encoding]::UTF8.GetString($Response.Content) }
    return [string]$Response.Content
}

function Test-ExpoUp {
    try {
        $response = Invoke-WebRequest -Uri 'http://127.0.0.1:8081/status' -UseBasicParsing -TimeoutSec 3
        return (Get-ResponseText $response) -match 'packager-status:running'
    } catch {
        return $false
    }
}

# The manifest Expo Go asks for: its hostUri is the address the dev server advertises.
function Get-ExpoManifest {
    try {
        $headers = @{ 'expo-platform' = 'ios'; 'Accept' = 'application/expo+json,application/json' }
        $response = Invoke-WebRequest -Uri 'http://127.0.0.1:8081/' -Headers $headers -UseBasicParsing -TimeoutSec 60
        return (Get-ResponseText $response) | ConvertFrom-Json
    } catch {
        return $null
    }
}

function Get-ExpoGoLink([object]$Manifest) {
    if ($null -eq $Manifest) { return $null }
    $hostUri = $Manifest.extra.expoClient.hostUri
    if ([string]::IsNullOrWhiteSpace($hostUri)) { return $null }
    return "exp://$hostUri"
}

# This PC's IPv4 address on the default route, through a physical Wi-Fi or Ethernet adapter.
# Virtual adapters (WSL, Hyper-V, VPN tunnels) are skipped: the phone cannot reach them.
function Get-LanAddress {
    $physical = @(Get-NetAdapter -Physical -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Up' })
    $routes = @(Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Where-Object {
            $index = $_.InterfaceIndex
            @($physical | Where-Object { $_.ifIndex -eq $index }).Count -gt 0
        })
    $ranked = $routes | Sort-Object {
        $_.RouteMetric + (Get-NetIPInterface -InterfaceIndex $_.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue).InterfaceMetric
    }
    foreach ($route in $ranked) {
        $address = Get-NetIPAddress -InterfaceIndex $route.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
            Where-Object { $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1
        if ($null -ne $address) {
            $adapter = $physical | Where-Object { $_.ifIndex -eq $route.InterfaceIndex } | Select-Object -First 1
            return [pscustomobject]@{ Address = $address.IPAddress; InterfaceIndex = $route.InterfaceIndex; Adapter = $adapter.Name }
        }
    }
    return $null
}

function Read-State {
    if (-not (Test-Path $StateFile)) { return $null }
    try { return Get-Content -Raw $StateFile | ConvertFrom-Json } catch { return $null }
}
