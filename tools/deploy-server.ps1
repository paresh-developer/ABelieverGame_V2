<#
.SYNOPSIS
    Puts the built game on the live server, where game.gayatrisanatanvedicfoundation.org serves it.

.DESCRIPTION
    Builds the game (unless -NoBuild), checks it has no online addresses, packs game/dist, uploads it to the
    foundation's Google Cloud VM and swaps it in at /var/www/believer-game in one step. Players get the new
    files at once: index.html is never cached and every other built file has a new name when it changes.

    On the server: nginx serves /var/www/believer-game on 127.0.0.1:8081 only (site "believer-game"), and the
    service cloudflared-game runs the named tunnel "believer-game" (/etc/cloudflared/believer-game.yml) that
    the DNS record for game.gayatrisanatanvedicfoundation.org points at. Needs gcloud signed in on this PC.

.EXAMPLE
    .\tools\deploy-server.ps1
.EXAMPLE
    .\tools\deploy-server.ps1 -NoBuild     # upload the dist that is already built
#>
param(
    [switch]$NoBuild,
    [string]$Project = "project-7e8b58a8-8a52-46f3-a01",
    [string]$Vm = "gsvf-app-db-ubuntu-instance-20261126-142009",
    [string]$Zone = "us-central1-c",
    [string]$HostKey = "SHA256:W7/moYmXJI7+PmdEJDuSEL/i57T/22gMCt0Hry7IWJw"
)

$ErrorActionPreference = "Stop"
$game = Join-Path (Split-Path $PSScriptRoot -Parent) "game"
$env:CLOUDSDK_CORE_PROJECT = $Project
$sdk = Join-Path $env:LOCALAPPDATA "Google\Cloud SDK\google-cloud-sdk\bin"
if (Test-Path $sdk) { $env:PATH = "$sdk;$env:PATH" }

if (-not $NoBuild) {
    npm --prefix $game run build
    if ($LASTEXITCODE) { throw "The build failed." }
}
npm --prefix $game run check-offline
if ($LASTEXITCODE) { throw "The build has online addresses; fix them before publishing." }

$archive = Join-Path $env:TEMP "believer-dist.tar.gz"
tar.exe -czf $archive -C (Join-Path $game "dist") .
if ($LASTEXITCODE) { throw "Packing dist failed." }
$hash = (Get-FileHash $archive -Algorithm SHA256).Hash.ToLower()
Write-Host ("Uploading {0:N1} MB..." -f ((Get-Item $archive).Length / 1MB))

gcloud.cmd compute scp --zone $Zone --quiet $archive "${Vm}:/tmp/believer-dist.tar.gz"
if ($LASTEXITCODE) { throw "The upload failed." }

$script = @"
set -e
echo '$hash  /tmp/believer-dist.tar.gz' | sha256sum -c --quiet
sudo rm -rf /var/www/believer-game.new && sudo mkdir -p /var/www/believer-game.new
sudo tar -xzf /tmp/believer-dist.tar.gz -C /var/www/believer-game.new
sudo chown -R root:root /var/www/believer-game.new && sudo chmod -R a+rX /var/www/believer-game.new
sudo rm -rf /var/www/believer-game.old
[ -d /var/www/believer-game ] && sudo mv /var/www/believer-game /var/www/believer-game.old
sudo mv /var/www/believer-game.new /var/www/believer-game && sudo rm -rf /var/www/believer-game.old
rm -f /tmp/believer-dist.tar.gz
curl -s -o /dev/null -w 'server: %{http_code}\n' http://127.0.0.1:8081/
systemctl is-active nginx cloudflared-game
"@
$b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($script.Replace("`r", "")))
gcloud.cmd compute ssh $Vm --zone $Zone --quiet --command "echo $b64 | base64 -d | bash" -- -hostkey $HostKey
if ($LASTEXITCODE) { throw "Swapping in the new files failed." }
Remove-Item $archive

$code = (Invoke-WebRequest "https://game.gayatrisanatanvedicfoundation.org/" -UseBasicParsing -TimeoutSec 30).StatusCode
Write-Host "Live: https://game.gayatrisanatanvedicfoundation.org/ ($code)" -ForegroundColor Green
