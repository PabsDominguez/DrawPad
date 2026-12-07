# DrawPad installer (Windows, PowerShell). Run from a clone of the repo:  .\install.ps1
# Same as install.sh: puts `drawpad` on the PATH (npm link: runs from this folder, so `drawpad update` = git pull
# here), then `drawpad setup` (skill for every agent, checks). Boards open in your default browser.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

function Need($what, $how) { Write-Host "DrawPad needs $what"; Write-Host "  $how"; exit 1 }
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Need 'git' 'https://git-scm.com (or: winget install Git.Git)' }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Need 'Node 22.18 or newer' 'https://nodejs.org (or: winget install OpenJS.NodeJS)' }
if ([version]((node -v).TrimStart('v')) -lt [version]'22.18.0') { Need "Node 22.18 or newer (you have $(node -v))" 'https://nodejs.org (or: winget upgrade OpenJS.NodeJS)' }

npm link *> $null
if ($LASTEXITCODE -ne 0) { Write-Host 'npm link failed; try again from an Administrator PowerShell'; exit 1 }
if (-not (Get-Command drawpad -ErrorAction SilentlyContinue)) { Write-Host "drawpad is not on your PATH (check: npm prefix -g)"; exit 1 }
drawpad setup @args
