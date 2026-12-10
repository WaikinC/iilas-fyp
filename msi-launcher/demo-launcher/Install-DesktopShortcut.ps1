[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
$workspace=Split-Path -Parent $PSScriptRoot
$launcher=Join-Path $workspace 'Start-IILAS-Demo.cmd'
if(-not(Test-Path -LiteralPath $launcher -PathType Leaf)){throw 'The prepared launcher is missing.'}
$desktop=[Environment]::GetFolderPath('Desktop')
$destination=Join-Path $desktop 'Start IILAS Demo.lnk'
$target=Join-Path $env:WINDIR 'System32\cmd.exe'
$arguments='/d /c ""'+$launcher+'""'
$shell=New-Object -ComObject WScript.Shell
if(Test-Path -LiteralPath $destination){
 $existing=$shell.CreateShortcut($destination)
 if($existing.TargetPath -ne $target -or $existing.Arguments -ne $arguments -or $existing.WorkingDirectory -ne $workspace){throw 'A different Desktop shortcut exists; it was preserved.'}
}else{
 $shortcut=$shell.CreateShortcut($destination)
 $shortcut.TargetPath=$target
 $shortcut.Arguments=$arguments
 $shortcut.WorkingDirectory=$workspace
 $shortcut.Description='Start the approved MSI demo services and show readiness. Missing blockchain history requires recovery.'
 $shortcut.IconLocation=(Join-Path $env:WINDIR 'System32\shell32.dll')+',14'
 $shortcut.WindowStyle=1
 $shortcut.Save()
}
$check=$shell.CreateShortcut($destination)
if(-not(Test-Path -LiteralPath $destination -PathType Leaf) -or $check.TargetPath -ne $target -or $check.Arguments -ne $arguments -or $check.WorkingDirectory -ne $workspace){throw 'Shortcut verification failed.'}
[pscustomobject]@{created=$true;shortcut=$destination;targetVerified=$true;workingDirectoryVerified=$true;startsOnLogin=$false}|ConvertTo-Json -Compress