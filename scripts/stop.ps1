<#
.SYNOPSIS
Stops the Chess Coach backend and the Expo dev server that scripts\start.ps1 started, and frees their ports.

.DESCRIPTION
Ends each service with every process it started, then anything from this repository still holding
port 8000 or 8081. A program from elsewhere on one of those ports is left alone and reported.
#>
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\common.ps1')

# Leftovers from this repository: an Expo CLI or Metro worker under app\, or the backend under engine\.
function Get-Leftovers {
    $app = Join-Path $Root 'app\node_modules'
    $engine = Join-Path $Root 'engine'
    @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
            $line = $_.CommandLine
            if ($null -eq $line) { return $false }
            $inApp = $line.IndexOf($app, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and
                ($line -match 'expo[\\/]bin[\\/]cli' -or $line -match 'jest-worker|metro')
            $inEngine = $line.IndexOf($engine, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and $line -match 'chess-coach(\.exe)?"?\s+serve'
            $inApp -or $inEngine
        })
}

$stopped = @()
foreach ($service in @($Services.expo, $Services.backend)) {
    $name = $service.Name
    $servicePid = Read-ServicePid $name
    if (Test-ProcessAlive $servicePid) {
        Stop-ProcessTree $servicePid
        $stopped += $service.Title
    }
    foreach ($owner in (Get-PortOwners $service.Port)) {
        $info = Get-ProcessInfo $owner
        if (Test-OwnProcess $info) {
            Stop-ProcessTree $owner
            if ($stopped -notcontains $service.Title) { $stopped += $service.Title }
        }
    }
    Remove-Item -Force -ErrorAction SilentlyContinue (Get-PidFile $name)
}

foreach ($leftover in (Get-Leftovers)) { Stop-ProcessTree ([int]$leftover.ProcessId) }

# Wait for Windows to release the ports.
$deadline = (Get-Date).AddSeconds(15)
$busy = @()
do {
    $busy = @(@($Services.backend, $Services.expo) | Where-Object { @(Get-PortOwners $_.Port).Count -gt 0 })
    if ($busy.Count -eq 0) { break }
    Start-Sleep -Milliseconds 300
} while ((Get-Date) -lt $deadline)

Remove-Item -Force -ErrorAction SilentlyContinue $StateFile, (Join-Path $LocalDir 'expo-token.once')

if ($stopped.Count -gt 0) {
    Write-Host "Stopped the $($stopped -join ' and the ')."
} else {
    Write-Host 'Nothing from Chess Coach was running.'
}
foreach ($service in $busy) {
    foreach ($owner in (Get-PortOwners $service.Port)) {
        $info = Get-ProcessInfo $owner
        $label = '(unknown)'
        if ($null -ne $info) { $label = $info.Name }
        Write-Host "Port $($service.Port) is still in use by $label (PID $owner), which did not come from Chess Coach." -ForegroundColor Yellow
    }
}
if ($busy.Count -eq 0) { Write-Host 'Ports 8000 and 8081 are free.' }
