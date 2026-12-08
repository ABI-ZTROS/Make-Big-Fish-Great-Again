# MBFGA publish helper (ASCII only -- avoids PowerShell 5.1 codepage issues)
#
# Usage:
#   .\publish.ps1                          # validate only
#   .\publish.ps1 -GitHubUser ABI-ZTROS    # validate + rewrite repo URLs
#
# This script never touches your GitHub/npm account. It only validates locally
# and rewrites package.json metadata. Pushing and submitting are yours to do.

param(
    [string]$GitHubUser = ""
)

$ErrorActionPreference = 'Stop'
$repo = $PSScriptRoot
Push-Location $repo

try {
    Write-Host ""
    Write-Host "=== MBFGA pre-publish check ===" -ForegroundColor Cyan

    Write-Host "[1/5] syntax..." -ForegroundColor Yellow
    node --check lib/index.js
    if ($LASTEXITCODE -ne 0) { throw "lib/index.js syntax error" }
    node --check lib/client.js
    if ($LASTEXITCODE -ne 0) { throw "lib/client.js syntax error" }
    Write-Host "      OK" -ForegroundColor Green

    Write-Host "[2/5] contract + JSON + tests..." -ForegroundColor Yellow
    node scripts/prepublish-check.cjs
    if ($LASTEXITCODE -ne 0) { throw "pre-publish check failed" }

    Write-Host "[3/5] bundle contract (dsh.pub / DSH Hub simulation)..." -ForegroundColor Yellow
    node scripts/verify-bundle-contract.cjs
    if ($LASTEXITCODE -ne 0) { throw "bundle contract failed -- submission would be rejected" }

    if ($GitHubUser) {
        Write-Host "[4/5] rewrite repo URLs -> $GitHubUser ..." -ForegroundColor Yellow
        node scripts/rewrite-repo.cjs $GitHubUser
        if ($LASTEXITCODE -ne 0) { throw "rewrite failed" }
    } else {
        Write-Host "[4/5] no -GitHubUser given, keeping placeholders" -ForegroundColor DarkGray
    }

    Write-Host "[5/5] pack..." -ForegroundColor Yellow
    Get-ChildItem "$repo\*.tgz" -ErrorAction SilentlyContinue | Remove-Item -Force
    # npm writes its pack summary to stderr; PowerShell 5.1 turns ANY stderr line
    # into a NativeCommandError even under $ErrorActionPreference=Continue.
    # Redirect through cmd so the stream never reaches PowerShell's error channel.
    $null = cmd /c "npm pack >nul 2>nul"
    $tgz = Get-ChildItem "$repo\*.tgz" | Select-Object -First 1
    if (-not $tgz) { throw "npm pack produced no tarball" }
    $sha = (Get-FileHash $tgz.FullName -Algorithm SHA256).Hash
    Write-Host ("      " + $tgz.Name + "  " + [math]::Round($tgz.Length / 1KB, 2) + "KB") -ForegroundColor Green
    Write-Host ("      SHA256 " + $sha) -ForegroundColor Green

    Write-Host ""
    Write-Host "=== local checks passed ===" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "Three steps need your own account (script will not do these):" -ForegroundColor White
    Write-Host ""
    Write-Host "  1) create an empty GitHub repo named mbfga (no README/LICENSE)"
    $u = if ($GitHubUser) { $GitHubUser } else { "<your-user>" }
    Write-Host "  2) push:"
    Write-Host "       git remote add origin git@github.com:$u/mbfga.git"
    Write-Host "       git push -u origin main"
    Write-Host "  3) add repo Topics: dsh-plugin deepseek-harness cordis prompt-engineering"
    Write-Host ""
    Write-Host "Then submit the repo URL (both are paste-and-go):" -ForegroundColor White
    Write-Host "  - https://dsh.pub/en/submit/    (auto validate + auto merge)"
    Write-Host "  - https://dshhub.dev/submit     (manual review)"
    Write-Host ""
    Write-Host "Optional: publish to npm so users can install by name" -ForegroundColor White
    Write-Host "       npm login && npm publish --access public"
    Write-Host "       then users run: dsh plugin --profile desktop add mbfga"
    Write-Host ""
}
finally {
    Pop-Location
}
