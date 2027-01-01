<#
.SYNOPSIS
Has this computer fetch and analyse games for the hosted copy, now and every time you sign in to Windows.

.DESCRIPTION
Makes a scheduled task for you, without administrator rights, and starts it. It runs without a window, and starts
the worker again when it ended with an error. scripts\worker-stop.ps1 stops it, and with -Remove takes it away.
docs\worker.md says what the worker does and how to see how it is.

.PARAMETER TaskName
What the task is called. Give another name to try it beside the real one, together with another -DataDir.

.PARAMETER DataDir
Where the worker keeps its files. Never the folder with your own games.

.PARAMETER Settings
The file with the settings of the hosted copy. One that it does not have is taken from the environment.
#>
param(
    [string]$TaskName = 'ChessBrain worker',
    [string]$DataDir = '',
    [string]$Settings = ''
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$engine = Join-Path $root 'engine'
if ($DataDir -eq '') { $DataDir = Join-Path $engine 'data-site' }
if ($Settings -eq '') { $Settings = Join-Path $root '.env' }
$DataDir = [IO.Path]::GetFullPath($DataDir)
$Settings = [IO.Path]::GetFullPath($Settings)

foreach ($needed in @(
        @((Join-Path $engine '.venv\Scripts\python.exe'), 'Run "uv sync" in engine first.'),
        @((Join-Path $engine 'node_modules\stockfish\bin\stockfish-19-lite-single.js'), 'Run "npm ci" in engine first.'))) {
    if (-not (Test-Path $needed[0])) {
        Write-Host "$($needed[0]) is missing. $($needed[1])" -ForegroundColor Red
        exit 1
    }
}
New-Item -ItemType Directory -Force $DataDir | Out-Null
$log = Join-Path $DataDir 'worker.log'

$running = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($null -ne $running -and $running.State -eq 'Running') {
    Write-Host "The task '$TaskName' is running already. Its log is $log."
    exit 0
}

$run = Join-Path $PSScriptRoot 'lib\run-worker.ps1'
$arguments = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$run`" " +
    "-DataDir `"$DataDir`" -Settings `"$Settings`" -Log `"$log`""
$me = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $me
$who = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited
# Without a priority of its own a task gets less of the processor than every other program.
$how = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -Priority 5
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $who -Settings $how `
    -Description 'Fetches and analyses games for the hosted copy of ChessBrain.' -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName

Write-Host "The worker is starting, and starts again whenever you sign in to Windows."
Write-Host "Its log is $log."
Write-Host "Stop it with scripts\worker-stop.ps1, and take it away with scripts\worker-stop.ps1 -Remove."
