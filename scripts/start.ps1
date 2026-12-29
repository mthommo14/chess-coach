<#
.SYNOPSIS
Starts Chess Coach in the background: for Expo Go on the phone, or with -Browser only for a browser on this PC.

.DESCRIPTION
For the phone it starts the backend and the Expo dev server. Everything it starts keeps running after this
window closes. Logs, process ids and the QR code go to logs\.
Running it again while it is healthy changes nothing. scripts\stop.ps1 stops all of it.

.PARAMETER Browser
Start only the backend, which serves the web app at http://localhost:8000 to this PC and to nothing else.
The web app is built first when it has changed. No Expo dev server, no address on the network, no firewall rule.

.PARAMETER Tunnel
Serve the app through Expo's tunnel instead of the home network, for when the phone cannot reach
this PC directly. Needs an Expo access token in EXPO_TOKEN, or a one-off `npx expo login`.
#>
[CmdletBinding(DefaultParameterSetName = 'Phone')]
param(
    [Parameter(ParameterSetName = 'Browser')][switch]$Browser,
    [Parameter(ParameterSetName = 'Phone')][switch]$Tunnel
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\common.ps1')

$Mode = 'lan'
if ($Tunnel) { $Mode = 'tunnel' }
if ($Browser) { $Mode = 'browser' }

function Write-Step([string]$Text) { Write-Host "- $Text" }
function Write-Problem([string]$Text) { Write-Host $Text -ForegroundColor Yellow }

function Stop-WithError([string]$Text) {
    Write-Host ''
    Write-Host $Text -ForegroundColor Red
    exit 1
}

function Show-LogTail([string]$Name) {
    $log = Get-LogFile $Name
    if (Test-Path $log) {
        Write-Host "Last lines of $log :"
        Get-Content $log -Tail 15 | ForEach-Object { Write-Host "    $_" }
    }
}

# ----- prerequisites -----

function Get-ToolPath([string]$Name, [string]$Hint) {
    $command = Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -eq $command) { Stop-WithError "$Name was not found on PATH. $Hint" }
    return $command.Source
}

$Uv = Get-ToolPath 'uv' 'Install uv (https://docs.astral.sh/uv/) and open a new PowerShell window.'
$Node = Get-ToolPath 'node' 'Install Node.js 24 and open a new PowerShell window.'

$AppDir = Join-Path $Root 'app'
$EngineDir = Join-Path $Root 'engine'

# True when the web app was never built, or something it is made from changed after the last build.
function Test-WebAppStale {
    $page = Join-Path $AppDir 'dist\index.html'
    if (-not (Test-Path $page)) { return $true }
    $built = (Get-Item $page).LastWriteTimeUtc
    $sources = @('src', 'public', 'assets', 'dev', 'package.json') | ForEach-Object { Join-Path $AppDir $_ }
    $newer = Get-ChildItem -Path $sources -Recurse -File | Where-Object { $_.LastWriteTimeUtc -gt $built } | Select-Object -First 1
    return $null -ne $newer
}

$Build = $Mode -eq 'browser' -and (Test-WebAppStale)
if (($Mode -ne 'browser' -or $Build) -and -not (Test-Path (Join-Path $AppDir 'node_modules\expo\bin\cli'))) {
    Stop-WithError "The app's packages are missing. Run 'npm ci' in $AppDir, then start again."
}
if (-not (Test-Path (Join-Path $EngineDir 'node_modules\stockfish'))) {
    Stop-WithError "The engine's Stockfish package is missing. Run 'npm ci' in $EngineDir, then start again."
}

New-Item -ItemType Directory -Force -Path $Logs, $LocalDir | Out-Null

# ----- the access token -----

# In a browser the page and the API come from the same address on this PC, so no token is used.
if ($Mode -ne 'browser' -and -not (Test-Path $TokenFile)) {
    $bytes = New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $token = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
    Write-Utf8File $TokenFile $token
    Write-Step "Created a new access token in $TokenFile"
}

# ----- the tunnel needs an Expo account -----

$ExpoTokenHandoff = ''
if ($Mode -eq 'tunnel') {
    $userToken = [Environment]::GetEnvironmentVariable('EXPO_TOKEN', 'User')
    $expoHome = Join-Path $HOME '.expo'
    if ($env:EXPO_HOME) { $expoHome = $env:EXPO_HOME }
    $session = $null
    $stateJson = Join-Path $expoHome 'state.json'
    if (Test-Path $stateJson) {
        try { $session = (Get-Content -Raw $stateJson | ConvertFrom-Json).auth } catch { $session = $null }
    }
    if (-not $env:EXPO_TOKEN -and -not $userToken -and $null -eq $session) {
        Stop-WithError ("Tunnel mode needs an Expo account, and none is set up on this PC.`n" +
            "Create an access token at https://expo.dev/settings/access-tokens, then run:`n" +
            "    `$env:EXPO_TOKEN = '<your token>'; .\scripts\start.ps1 -Tunnel`n" +
            "Or sign in once with 'npx expo login' in $AppDir.")
    }
    if ($env:EXPO_TOKEN) {
        # The service starts outside this window, so a token set only here is handed over in a file it deletes.
        $ExpoTokenHandoff = Join-Path $LocalDir 'expo-token.once'
        Write-Utf8File $ExpoTokenHandoff $env:EXPO_TOKEN
    }
}

# ----- the address the phone will use -----

$Lan = $null
if ($Mode -eq 'lan') {
    $Lan = Get-LanAddress
    if ($null -eq $Lan) {
        Stop-WithError ("This PC has no Wi-Fi or Ethernet connection with an internet route, so the phone cannot reach it.`n" +
            "Connect to your home Wi-Fi, or run '.\scripts\start.ps1 -Tunnel'.")
    }
}

# ----- Windows Firewall -----

function Test-PortInList([string]$List, [int]$Port) {
    foreach ($item in ($List -split ',')) {
        $item = $item.Trim()
        if ($item -eq '*' -or $item -eq [string]$Port) { return $true }
        if ($item -match '^(\d+)-(\d+)$' -and $Port -ge [int]$Matches[1] -and $Port -le [int]$Matches[2]) { return $true }
    }
    return $false
}

# Reads the rules through the firewall's COM interface, which needs no administrator rights
# (Get-NetFirewallPortFilter -All does) and takes a fraction of a second.
function Get-FirewallVerdict([int]$Port, [int]$InterfaceIndex, [string]$Program) {
    $connection = Get-NetConnectionProfile -InterfaceIndex $InterfaceIndex -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -eq $connection) {
        return [pscustomobject]@{ Allowed = $false; Detail = 'Windows did not say whether this network is private or public.'; Category = $null; Network = $null }
    }
    $profileName = switch ([string]$connection.NetworkCategory) { 'DomainAuthenticated' { 'Domain' } default { [string]$connection.NetworkCategory } }
    $profileBit = switch ($profileName) { 'Domain' { 1 } 'Private' { 2 } default { 4 } }
    $verdict = [pscustomobject]@{ Allowed = $false; Detail = ''; Category = $profileName; Network = $connection.Name }

    $policy = New-Object -ComObject HNetCfg.FwPolicy2
    if (-not $policy.FirewallEnabled($profileBit)) {
        $verdict.Allowed = $true
        $verdict.Detail = "Windows Firewall is off for $profileName networks."
        return $verdict
    }

    $allow = $null
    foreach ($rule in $policy.Rules) {
        # Inbound, on, for this kind of network, TCP or any protocol.
        if ($rule.Direction -ne 1 -or -not $rule.Enabled -or ($rule.Profiles -band $profileBit) -eq 0) { continue }
        if (@(6, 256) -notcontains $rule.Protocol) { continue }
        if (-not [string]::IsNullOrEmpty($rule.ServiceName) -and $rule.ServiceName -ne '*') { continue }
        $anyProgram = [string]::IsNullOrEmpty($rule.ApplicationName)
        $programMatches = $anyProgram -or [Environment]::ExpandEnvironmentVariables($rule.ApplicationName) -ieq $Program
        $ports = [string]$rule.LocalPorts
        if ([string]::IsNullOrEmpty($ports)) { $ports = '*' }
        # A rule for any program on any port is not one for the dev server.
        if (-not $programMatches -or -not (Test-PortInList $ports $Port) -or ($anyProgram -and $ports -eq '*')) { continue }
        if ($rule.Action -eq 0) {
            $verdict.Detail = "the rule '$($rule.Name)' blocks it on $profileName networks."
            return $verdict
        }
        if ($null -eq $allow) { $allow = $rule }
    }
    if ($null -ne $allow) {
        $verdict.Allowed = $true
        $verdict.Detail = "the rule '$($allow.Name)' allows it on $profileName networks."
    } else {
        $verdict.Detail = "no rule allows it on $profileName networks."
    }
    return $verdict
}

function Show-FirewallCheck {
    if ($Mode -ne 'lan') { return }
    try {
        $verdict = Get-FirewallVerdict -Port 8081 -InterfaceIndex $Lan.InterfaceIndex -Program $Node
    } catch {
        $verdict = [pscustomobject]@{ Allowed = $false; Detail = "the firewall rules could not be read. $($_.Exception.Message)"; Category = $null; Network = $null }
    }
    if ($verdict.Allowed) {
        Write-Step "Windows Firewall lets the phone reach port 8081, because $($verdict.Detail)"
        return
    }
    Write-Host ''
    Write-Problem "Windows Firewall may block the phone from port 8081, because $($verdict.Detail)"
    Write-Host 'To allow the dev server on private networks, run this once in PowerShell opened as administrator:'
    Write-Host "    New-NetFirewallRule -DisplayName 'Chess Coach dev server' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8081 -Profile Private"
    if ($verdict.Category -eq 'Public') {
        Write-Host ("Windows treats the network '$($verdict.Network)' as public, so that rule only helps once you mark it private " +
            "in Settings, Network and internet, Wi-Fi, $($verdict.Network).")
    }
}

# ----- what is running already -----

$state = Read-State
$backendUp = Test-BackendHealthy
$expoUp = $Mode -ne 'browser' -and (Test-ExpoUp)
$needed = @($Services.backend)
if ($Mode -ne 'browser') { $needed += $Services.expo }

# The phone's backend asks for the token, which the page in the browser does not have. The browser's backend asks
# for none, so the dev server must not pass the home network on to it.
if ($backendUp -and (Test-BackendAsksForToken) -ne ($Mode -ne 'browser')) {
    $for = if ($Mode -eq 'browser') { 'the phone' } else { 'a browser on this PC only' }
    Stop-WithError "Chess Coach is already running for $for. Run .\scripts\stop.ps1, then start again."
}

# The backend checks that Claude answers in the background after it starts, which takes a few seconds,
# so a fresh start would otherwise always report the coach as unavailable.
function Wait-CoachReady([object]$Health, [int]$Seconds) {
    $deadline = (Get-Date).AddSeconds($Seconds)
    while ($null -ne $Health -and $Health.claude -ne 'ready' -and (Get-Date) -lt $deadline) {
        Start-Sleep -Seconds 2
        $Health = Get-BackendHealth
    }
    return $Health
}

function Show-Ready([object]$Health, [string]$Link) {
    $Health = Wait-CoachReady $Health 60
    Write-Host ''
    Write-Host 'Chess Coach is running.' -ForegroundColor Green
    if ($null -ne $Health) {
        $c = $Health.counts
        $coach = if ($Health.claude -eq 'ready') { 'coach ready' } else { 'coach not answering' }
        Write-Host ("  Backend   http://127.0.0.1:8000, {0}, {1} analysed games, {2} of your puzzles, {3} library puzzles" -f `
                $coach, $c.analysed_games, $c.my_puzzles, $c.library_puzzles)
        if ($Health.claude -ne 'ready') {
            Write-Problem '  The coach could not reach Claude. Check that Claude Code is signed in on this PC, then run stop.ps1 and start.ps1.'
        }
    }
    if ($Mode -eq 'lan') { Write-Host "  App       http://$($Lan.Address):8081 on $($Lan.Adapter)" }
    Write-Host ''
    if ($Mode -eq 'browser') {
        Write-Host '  Open in a browser on this PC:  http://localhost:8000' -ForegroundColor Cyan
    } else {
        Write-Host "  Open in Expo Go:  $Link" -ForegroundColor Cyan
        Write-Host "  QR code:          $QrFile"
    }
    Write-Host ''
    Write-Host '  Logs are in logs\. Stop everything with .\scripts\stop.ps1'
}

if ($Build) {
    Write-Step 'Building the web app. This takes a minute or two.'
    # cmd does the redirection: Windows PowerShell 5.1 takes a program's first line on stderr for a failure.
    & cmd.exe /d /c "cd /d `"$AppDir`" && npm run build:web > `"$(Get-LogFile 'build')`" 2>&1"
    if ($LASTEXITCODE -ne 0) {
        Show-LogTail 'build'
        Stop-WithError 'The web app could not be built. The log above says why.'
    }
}

if ($backendUp -and $expoUp) {
    $link = Get-ExpoGoLink (Get-ExpoManifest)
    Write-Host 'The backend and the Expo dev server are already running and healthy. Nothing was changed.'
    if ($null -ne $state -and $state.mode -ne $Mode) {
        Write-Problem "They are running in $($state.mode) mode. To switch, run .\scripts\stop.ps1 and start again."
        $Mode = $state.mode
    } elseif ($Mode -eq 'lan' -and $null -ne $state -and $state.host -ne $Lan.Address) {
        Write-Problem ("This PC's address changed from $($state.host) to $($Lan.Address), so the phone will not find the app. " +
            'Run .\scripts\stop.ps1, then start again.')
    }
    Show-FirewallCheck
    Show-Ready (Get-BackendHealth) $link
    exit 0
}

# A port held by something that is not a healthy Chess Coach service cannot be fixed from here.
foreach ($service in $needed) {
    $healthy = ($service.Name -eq 'backend' -and $backendUp) -or ($service.Name -eq 'expo' -and $expoUp)
    if ($healthy) { continue }
    foreach ($owner in (Get-PortOwners $service.Port)) {
        $info = Get-ProcessInfo $owner
        $name = '(unknown)'
        if ($null -ne $info) { $name = $info.Name }
        if (Test-OwnProcess $info) {
            Stop-WithError ("Port $($service.Port) is held by a Chess Coach process ($name, PID $owner) that is not answering. " +
                'Run .\scripts\stop.ps1, then start again.')
        }
        Stop-WithError "Port $($service.Port) is in use by $name (PID $owner). Close that program, then start again."
    }
}

# ----- starting a service outside this window -----

function Start-Detached([string]$Name, [string]$WorkDir, [string]$Exe, [string]$Script, [string]$Arguments,
    [string]$Environment, [string]$TokenVariables, [string]$ExpoTokenFile, [string]$SettingsFile) {
    $log = Get-LogFile $Name
    if (Test-Path $log) { Move-Item -Force $log (Join-Path $Logs "$Name.previous.log") }
    Write-Utf8File $log ''
    $runner = Join-Path $PSScriptRoot 'lib\run-service.ps1'
    # Optional values are left out when empty: Windows PowerShell 5.1 can drop an empty quoted argument.
    $values = [ordered]@{
        WorkDir = $WorkDir; Exe = $Exe; Script = $Script; Arguments = $Arguments; Log = $log; Environment = $Environment
        TokenFile = ''; TokenVariables = $TokenVariables; ExpoTokenFile = $ExpoTokenFile; SettingsFile = $SettingsFile
    }
    if ($TokenVariables -ne '') { $values.TokenFile = $TokenFile }
    $commandLine = "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$runner`""
    foreach ($key in $values.Keys) {
        if (-not [string]::IsNullOrEmpty($values[$key])) { $commandLine += " -$key `"$($values[$key])`"" }
    }
    # Created through WMI, the runner belongs to no shell, terminal or job, so closing them leaves it running.
    $startup = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }
    $result = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
        CommandLine = $commandLine; CurrentDirectory = $WorkDir; ProcessStartupInformation = $startup
    }
    if ($result.ReturnValue -ne 0) {
        foreach ($left in @($ExpoTokenFile, $SettingsFile) -ne '') { Remove-Item $left -Force -ErrorAction SilentlyContinue }
        Stop-WithError "Windows could not start the $Name (error $($result.ReturnValue))."
    }
    Write-Utf8File (Get-PidFile $Name) ([string]$result.ProcessId)
    return [int]$result.ProcessId
}

function Wait-Until([string]$Name, [int]$ProcessId, [int]$Seconds, [scriptblock]$Ready) {
    $deadline = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $deadline) {
        if (& $Ready) { return }
        if (-not (Test-ProcessAlive $ProcessId)) {
            Show-LogTail $Name
            Stop-WithError "The $Name stopped while starting. The log above says why."
        }
        Start-Sleep -Milliseconds 500
    }
    Show-LogTail $Name
    Stop-WithError "The $Name did not become ready within $Seconds seconds."
}

if ($backendUp) {
    Write-Step 'The backend is already running.'
} else {
    Write-Step 'Starting the backend on 127.0.0.1:8000'
    # The service starts outside this window, so what is set only here is handed over, in a file it deletes. The token
    # is not: a browser has none, and the phone's is in a file of its own.
    $settings = @{}
    Get-ChildItem Env: | Where-Object { $_.Name -like 'CHESS_COACH_*' -or $_.Name -eq 'OPENROUTER_API_KEY' } |
        Where-Object { $_.Name -ne 'CHESS_COACH_TOKEN' } | ForEach-Object { $settings[$_.Name] = $_.Value }
    # What comes through a tunnel is only answered under a name the backend was given. Expo's tunnels are under
    # exp.direct, with a new name whenever the old one is taken.
    if (-not $env:CHESS_COACH_ALLOWED_HOSTS -and $Mode -ne 'browser') { $settings.CHESS_COACH_ALLOWED_HOSTS = '.exp.direct' }
    $settingsHandoff = Join-Path $LocalDir 'backend-settings.once'
    Write-Utf8File $settingsHandoff ($settings | ConvertTo-Json)
    $tokenVariables = if ($Mode -eq 'browser') { '' } else { 'CHESS_COACH_TOKEN' }
    $backendPid = Start-Detached -Name 'backend' -WorkDir $EngineDir -Exe $Uv -Script '' -Arguments 'run chess-coach serve' `
        -Environment 'PYTHONUNBUFFERED=1' -TokenVariables $tokenVariables -ExpoTokenFile '' -SettingsFile $settingsHandoff
    Wait-Until 'backend' $backendPid 180 { Test-BackendHealthy }
}

if ($Mode -eq 'browser') {
    Show-Ready (Get-BackendHealth) ''
    exit 0
}

if ($expoUp) {
    Write-Step 'The Expo dev server is already running.'
} else {
    $arguments = 'start --port 8081'
    $environment = 'CHESS_COACH_API_TARGET=http://127.0.0.1:8000'
    if ($Mode -eq 'lan') {
        $arguments += ' --lan'
        # Expo otherwise picks its own address, which can be a WSL or Hyper-V adapter the phone cannot reach.
        $environment += ";REACT_NATIVE_PACKAGER_HOSTNAME=$($Lan.Address)"
        Write-Step "Starting the Expo dev server for $($Lan.Address):8081"
    } else {
        $arguments += ' --tunnel'
        Write-Step 'Starting the Expo dev server with a tunnel'
    }
    $expoCli = Join-Path $AppDir 'node_modules\expo\bin\cli'
    $expoPid = Start-Detached -Name 'expo' -WorkDir $AppDir -Exe $Node -Script $expoCli -Arguments $arguments -Environment $environment `
        -TokenVariables 'EXPO_PUBLIC_CHESS_COACH_TOKEN' -ExpoTokenFile $ExpoTokenHandoff -SettingsFile ''
    Wait-Until 'expo' $expoPid 180 { Test-ExpoUp }
    if ($Mode -eq 'tunnel') {
        # The tunnel comes up after the server: wait until the manifest advertises it.
        Wait-Until 'expo' $expoPid 120 {
            $hostUri = [string](Get-ExpoManifest).extra.expoClient.hostUri
            $hostUri -ne '' -and $hostUri -notmatch '^(127\.0\.0\.1|localhost|\d+\.\d+\.\d+\.\d+)(:\d+)?$'
        }
    }
}

$link = Get-ExpoGoLink (Get-ExpoManifest)
if ($null -eq $link) { Stop-WithError 'The Expo dev server is up but did not return a manifest for Expo Go.' }

& $Node (Join-Path $AppDir 'dev\expo-go-qr.mjs') $link $QrFile | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Problem "The QR code could not be written to $QrFile." }

$hostName = $null
if ($Mode -eq 'lan') { $hostName = $Lan.Address }
$stateObject = [ordered]@{
    mode       = $Mode
    host       = $hostName
    link       = $link
    backendPid = Read-ServicePid 'backend'
    expoPid    = Read-ServicePid 'expo'
    startedAt  = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
}
Write-Utf8File $StateFile ($stateObject | ConvertTo-Json)

Show-FirewallCheck
Show-Ready (Get-BackendHealth) $link
