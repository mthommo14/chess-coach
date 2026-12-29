# Runs one Chess Coach service with its environment and writes its output to a log file.
# start.ps1 launches this through WMI, so the service is not a child of the shell that ran start.ps1
# and keeps running after that shell, terminal or agent session closes. Keep this file ASCII only.
param(
    [Parameter(Mandatory = $true)][string]$WorkDir,
    [Parameter(Mandatory = $true)][string]$Exe,
    # A script for $Exe to run, quoted here so a path with spaces still works.
    [string]$Script = '',
    [Parameter(Mandatory = $true)][string]$Arguments,
    [Parameter(Mandatory = $true)][string]$Log,
    # NAME=VALUE pairs separated by ';', for values that are not secret.
    [string]$Environment = '',
    # A one-off file with the settings of the window that started this, as JSON, deleted as soon as it is read. One can
    # be a key, which must not be on a command line.
    [string]$SettingsFile = '',
    # The Chess Coach token is read from its file here, so it never appears on a command line.
    [string]$TokenFile = '',
    [string]$TokenVariables = '',
    # A one-off file holding EXPO_TOKEN, deleted as soon as it is read.
    [string]$ExpoTokenFile = ''
)

$ErrorActionPreference = 'Stop'

# CI=1 makes Expo turn off reload on the phone, so it is never passed on.
Remove-Item Env:CI -ErrorAction SilentlyContinue

foreach ($pair in ($Environment -split ';')) {
    if ($pair -notmatch '=') { continue }
    $name, $value = $pair -split '=', 2
    Set-Item -Path "Env:$name" -Value $value
}
if ($SettingsFile -ne '' -and (Test-Path $SettingsFile)) {
    $given = Get-Content -Raw -Encoding UTF8 $SettingsFile
    Remove-Item $SettingsFile -Force
    foreach ($one in ($given | ConvertFrom-Json).PSObject.Properties) { Set-Item -Path "Env:$($one.Name)" -Value $one.Value }
}
if ($TokenFile -ne '') {
    $token = (Get-Content -Raw $TokenFile).Trim()
    foreach ($name in ($TokenVariables -split ',')) { Set-Item -Path "Env:$name" -Value $token }
}
if ($ExpoTokenFile -ne '' -and (Test-Path $ExpoTokenFile)) {
    $env:EXPO_TOKEN = (Get-Content -Raw $ExpoTokenFile).Trim()
    Remove-Item $ExpoTokenFile -Force
}

$stamp = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
[IO.File]::AppendAllText($Log, "[$stamp] starting in $WorkDir`r`n", (New-Object Text.UTF8Encoding($false)))

# cmd does the redirection so the output reaches the log unchanged; PowerShell 5.1 would re-encode it.
$target = "`"$Exe`""
if ($Script -ne '') { $target += " `"$Script`"" }
$command = "`"$target $Arguments >> `"$Log`" 2>&1`""
$process = Start-Process -FilePath 'cmd.exe' -ArgumentList "/d /s /c $command" -WorkingDirectory $WorkDir -NoNewWindow -Wait -PassThru
exit $process.ExitCode
