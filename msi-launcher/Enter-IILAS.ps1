# Dot-source: . .\Enter-IILAS.ps1
$ErrorActionPreference = 'Stop'
$iilasAppRoot = Join-Path $PSScriptRoot 'iilas-fyp'
$iilasResearchVenv = Join-Path $env:USERPROFILE '.venvs\iilas-fyp'
$env:JAVA_HOME = 'C:\Program Files\Java\jdk-21'
$env:PATH = 'C:\Program Files\nodejs;C:\Program Files\Java\jdk-21\bin;C:\Program Files\Git\cmd;' + (Join-Path $iilasResearchVenv 'Scripts') + ';' + $env:PATH
if (Test-Path -LiteralPath (Join-Path $iilasResearchVenv 'Scripts\python.exe')) { $env:VIRTUAL_ENV = $iilasResearchVenv }
Set-Location -LiteralPath $iilasAppRoot
Write-Output ('Execution host: ' + [Environment]::MachineName)
& node --version
& npm.cmd --version
& java --version
Write-Output 'Use npm.cmd run emulators and npm.cmd run dev in separate terminals.'
Write-Output 'Open only http://127.0.0.1:5173 or http://localhost:5173 for local testing.'