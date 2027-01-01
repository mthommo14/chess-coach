# What the scheduled task of worker-start.ps1 runs: the worker of the hosted copy, again after a minute whenever it
# ended with an error. It is over when the worker was told to stop. Windows PowerShell 5.1; keep this file ASCII only.
param(
    [Parameter(Mandatory = $true)][string]$DataDir,
    [Parameter(Mandatory = $true)][string]$Settings,
    [Parameter(Mandatory = $true)][string]$Log
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$engine = Join-Path $root 'engine'
$python = Join-Path $engine '.venv\Scripts\python.exe'
$largest = 5MB

function Write-Log([string]$Text) {
    $stamp = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    [IO.File]::AppendAllText($Log, "$stamp $Text`r`n", (New-Object Text.UTF8Encoding($false)))
}

# Only what the worker needs, from the file or else from the environment. The file goes first, as in scripts/deploy.sh,
# so that the worker and the site have the same settings. Nothing in the file is run, and no value is written anywhere.
$lines = @()
if (Test-Path $Settings) { $lines = @(Get-Content -Encoding UTF8 $Settings) }
foreach ($name in 'SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SUPABASE_DB_HOST', 'SUPABASE_DB_PASSWORD', 'CHESS_COACH_BUCKET',
    'CHESS_COACH_WORKER_ALIVE_URL') {
    $line = $lines | Where-Object { $_.StartsWith("$name=") } | Select-Object -Last 1
    if ($null -eq $line) { continue }
    $value = $line.Substring($name.Length + 1).Trim()
    if ($value -match '^"(.*)"$' -or $value -match "^'(.*)'$") { $value = $Matches[1] }
    if ($value) { [Environment]::SetEnvironmentVariable($name, $value) }
}
$env:CHESS_COACH_DATA_DIR = $DataDir

while ($true) {
    if ((Test-Path $Log) -and (Get-Item $Log).Length -gt $largest) { Move-Item -Force $Log "$Log.old" }
    Write-Log 'starting'
    # cmd does the redirection so the output reaches the log unchanged; PowerShell 5.1 would re-encode it.
    $command = "`"`"$python`" -m chess_coach.cli worker >> `"$Log`" 2>&1`""
    $worker = Start-Process -FilePath 'cmd.exe' -ArgumentList "/d /s /c $command" -WorkingDirectory $engine -NoNewWindow -Wait -PassThru
    if ($worker.ExitCode -eq 0) { break }
    Write-Log "it ended with $($worker.ExitCode), and starts again in a minute"
    Start-Sleep -Seconds 60
}
Write-Log 'stopped'
