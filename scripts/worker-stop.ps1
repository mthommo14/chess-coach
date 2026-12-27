<#
.SYNOPSIS
Stops the worker of the hosted copy that scripts\worker-start.ps1 started.

.DESCRIPTION
The worker gives back the job it was at, which goes on where it was when a worker is there again. Until then the
site tells people that their games wait. It starts again when you next sign in to Windows, unless you add -Remove.

.PARAMETER TaskName
The name that was given to worker-start.ps1, if it was another.

.PARAMETER DataDir
The same for the worker's folder.

.PARAMETER Remove
Take the task away too, so that nothing starts with Windows any more. The worker's files stay.
#>
param(
    [string]$TaskName = 'ChessBrain worker',
    [string]$DataDir = '',
    [switch]$Remove
)

$ErrorActionPreference = 'Stop'
$engine = Join-Path (Split-Path -Parent $PSScriptRoot) 'engine'
if ($DataDir -eq '') { $DataDir = Join-Path $engine 'data-site' }
$env:CHESS_COACH_DATA_DIR = [IO.Path]::GetFullPath($DataDir)

# First it is asked, so that it gives back its job, and then what is left of the task is ended.
$failed = $false
Push-Location $engine
try {
    & (Join-Path $engine '.venv\Scripts\python.exe') -m chess_coach.cli worker --stop
    $failed = $LASTEXITCODE -ne 0
} finally {
    Pop-Location
}
$task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($null -ne $task) {
    Stop-ScheduledTask -TaskName $TaskName
    if ($Remove) {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Write-Host "The task '$TaskName' is gone. Nothing starts with Windows any more."
    }
} elseif ($Remove) {
    Write-Host "There was no task called '$TaskName'."
}
if ($failed) { exit 1 }
