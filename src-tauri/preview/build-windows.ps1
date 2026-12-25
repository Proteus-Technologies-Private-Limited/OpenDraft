# Builds the Explorer preview handler into dist\opendraft_preview.dll, and signs
# it when the release has a certificate. Tauri runs this before bundling
# (tauri.windows.conf.json); nsis-hooks.nsh and preview.wxs install the file.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$target = $env:TAURI_ENV_TARGET_TRIPLE
if (-not $target) { $target = (rustc -vV | Select-String '^host: (.*)$').Matches[0].Groups[1].Value }

cargo build --release --locked --lib --target $target --target-dir target
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

New-Item -ItemType Directory -Force dist | Out-Null
$dll = 'dist\opendraft_preview.dll'
Copy-Item "target\$target\release\opendraft_preview.dll" $dll -Force

if ($env:CERTIFICATE_THUMBPRINT) {
    $certificate = Get-Item "Cert:\CurrentUser\My\$($env:CERTIFICATE_THUMBPRINT)"
    $signature = Set-AuthenticodeSignature $dll -Certificate $certificate -HashAlgorithm SHA256 `
        -TimestampServer 'http://timestamp.digicert.com'
    if ($signature.Status -ne 'Valid') { throw "Could not sign ${dll}: $($signature.StatusMessage)" }
}
