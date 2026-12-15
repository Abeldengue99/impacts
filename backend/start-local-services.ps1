$ErrorActionPreference = 'Stop'

$apacheExe = 'C:\xampp\apache\bin\httpd.exe'
$apacheConfig = 'C:\xampp\apache\conf\httpd.conf'
$logDirectory = Join-Path $env:LOCALAPPDATA 'Impacta'
$logPath = Join-Path $logDirectory 'startup.log'

New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null

function Write-ImpactaLog([string]$Message) {
    Add-Content -LiteralPath $logPath -Encoding UTF8 -Value "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $Message"
}

function Get-ApacheListener {
    Get-NetTCPConnection -State Listen -LocalPort 80 -ErrorAction SilentlyContinue |
        Select-Object -First 1
}

$listener = Get-ApacheListener
if (-not $listener) {
    if (-not (Test-Path -LiteralPath $apacheExe) -or -not (Test-Path -LiteralPath $apacheConfig)) {
        Write-ImpactaLog 'Apache was not found at C:\xampp; the frontend web server may remain unavailable.'
        exit 1
    }

    Start-Process -FilePath $apacheExe -ArgumentList @('-f', $apacheConfig) -WorkingDirectory 'C:\xampp\apache\bin' -WindowStyle Hidden
    Write-ImpactaLog 'Apache start requested.'

    for ($attempt = 0; $attempt -lt 15; $attempt += 1) {
        Start-Sleep -Seconds 2
        $listener = Get-ApacheListener
        if ($listener) { break }
    }
}

if (-not $listener) {
    Write-ImpactaLog 'Apache did not open port 80 after the start request.'
    exit 1
}

Write-ImpactaLog "Apache is listening on port 80 (PID $($listener.OwningProcess))."
exit 0

