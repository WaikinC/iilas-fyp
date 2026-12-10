[CmdletBinding()]
param([ValidateSet('App','Emulators','Tools')][string]$Service='App')
. (Join-Path $PSScriptRoot 'Enter-IILAS.ps1')
switch ($Service) {
    'App' { & npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort }
    'Emulators' {
        $localProject = 'fyp-inventory-and-logistics'
        $localEnvironment = @{
            GCLOUD_PROJECT = $localProject
            GOOGLE_CLOUD_PROJECT = $localProject
            IILAS_FYP_COMPLETION_MODE = 'local-demo'
        }
        $previousEnvironment = @{}
        foreach ($name in $localEnvironment.Keys) {
            $previousEnvironment[$name] = [Environment]::GetEnvironmentVariable($name)
            [Environment]::SetEnvironmentVariable($name, $localEnvironment[$name])
        }
        try {
            & npm.cmd run emulators
        } finally {
            foreach ($name in $previousEnvironment.Keys) {
                [Environment]::SetEnvironmentVariable($name, $previousEnvironment[$name])
            }
        }
    }
    'Tools' { & python --version; & git --version; & javac --version }
}
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }